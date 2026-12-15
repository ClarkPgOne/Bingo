// Isolate the retained size of proxy subscriptions from browser and DOM memory.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import * as before from '../benchmarks/browsers/baseline-runtime.js'
import * as core from '@bingo/core'
import { reactive } from '@bingo/store'
import { records, readRecord } from '../benchmarks/complex/model.js'
import { median } from './bench-browser.mjs'

if (!global.gc) throw Error('Run with node --expose-gc')
const builds = { before, bingo: { ...core, reactive } }
const meta = {
  date: new Date().toISOString(),
  node: process.version,
  rows: 10000,
  warmups: 2,
  rounds: 6,
  units: 'JS heap bytes after collection, relative to raw rows. No DOM.',
}
const read = {
  pair: (row) => row.price + row.quantity,
  membership: (row) => row.price + row.quantity + Number('discount' in row),
  three: (row) => row.price + row.quantity + row.tax,
  deep: readRecord,
}
function heap() {
  global.gc()
  global.gc()
  return process.memoryUsage().heapUsed
}

function measure(api, kind, reread = false) {
  // Materialize raw data first. Keep it and the effects reachable across both GCs.
  const rows =
    kind === 'deep'
      ? Array.from({ length: meta.rows / 1000 }, () => records()).flat()
      : Array.from({ length: meta.rows }, () => ({ price: 2, quantity: 3, tax: 1 }))
  const results = new Array(meta.rows).fill(null)
  const start = heap()
  const data = rows.map(api.reactive)
  const stop = api.createRoot((dispose) => {
    for (let i = 0; i < data.length; i++)
      api.effect(() => {
        results[i] = read[kind](data[i])
      })
    return dispose
  })
  // Keep every cached branch reachable across collection, not just the first row.
  if (reread) {
    for (const row of data) {
      readRecord(row)
      readRecord(row)
    }
  }
  const mounted = heap()
  const expected = kind === 'deep' ? '0' : kind === 'three' ? 6 : 5
  assert.ok(results.every((n) => n === expected))
  if (kind === 'deep') data[0].account.profile.preferences.display.metrics.daily.total.value = '1'
  else data[0].price++
  api.flushSync()
  assert.equal(results[0], kind === 'deep' ? '1' : expected + 1)
  assert.equal(results[1], expected)
  assert.equal(rows.length, data.length)
  stop()
  // Retain both readings to distinguish changes in the baseline from mounted cost.
  return { base: start, mounted, delta: mounted - start }
}
// Compare both phases of the same build without changing the historical baseline.
if (process.argv.includes('--cache-sample')) {
  // A new VM gives each phase the same starting point, including an empty proxy cache.
  const sample = measure(builds.bingo, 'deep', process.argv.includes('--reread'))
  console.log(process.argv.includes('--readings') ? JSON.stringify(sample) : sample.delta)
} else if (process.argv.includes('--cache')) {
  const fresh = process.argv.includes('--fresh')
  if (fresh) meta.warmups = 0
  const samples = { first: [], repeated: [] }
  const readings = { first: [], repeated: [] }
  for (let round = -meta.warmups; round < meta.rounds; round++) {
    for (const phase of round % 2 ? ['first', 'repeated'] : ['repeated', 'first']) {
      const reading = fresh
        ? JSON.parse(
            execFileSync(
              process.execPath,
              [
                '--expose-gc',
                process.argv[1],
                '--cache-sample',
                '--readings',
                ...(phase === 'repeated' ? ['--reread'] : []),
              ],
              { encoding: 'utf8' },
            ),
          )
        : measure(builds.bingo, 'deep', phase === 'repeated')
      const { base, mounted, delta } = reading
      assert.ok(Number.isFinite(base) && base > 0 && mounted > base)
      assert.equal(mounted - base, delta)
      if (round >= 0) {
        readings[phase].push(reading)
        samples[phase].push(delta)
      }
    }
  }
  const medianBytes = { first: median(samples.first), repeated: median(samples.repeated) }
  mkdirSync('test-results', { recursive: true })
  writeFileSync(
    fresh ? 'test-results/subscription-cache-fresh.json' : 'test-results/subscription-cache.json',
    JSON.stringify(
      {
        meta: { ...meta, freshProcess: fresh },
        additionalReads: 2,
        samples,
        medianBytes,
        readings,
      },
      null,
      2,
    ) + '\n',
  )
  console.log('Deep subscription cache', medianBytes)
} else {
  const workloads = {}
  for (const kind of Object.keys(read)) {
    const samples = { before: [], bingo: [] }
    for (let i = -meta.warmups; i < meta.rounds; i++) {
      for (const id of i % 2 ? ['before', 'bingo'] : ['bingo', 'before']) {
        const value = measure(builds[id], kind).delta
        if (i >= 0) samples[id].push(value)
      }
    }
    const medianBytes = { before: median(samples.before), bingo: median(samples.bingo) }
    workloads[kind] = { samples, medianBytes }
    console.log(kind, medianBytes)
  }
  writeFileSync(
    'benchmarks/results/subscriptions.json',
    JSON.stringify({ meta, workloads }, null, 2) + '\n',
  )
}
