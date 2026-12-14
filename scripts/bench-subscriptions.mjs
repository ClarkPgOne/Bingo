// Isolate the retained size of proxy subscriptions from browser and DOM memory.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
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

function measure(api, kind) {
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
  const bytes = heap() - start
  const expected = kind === 'deep' ? '0' : kind === 'three' ? 6 : 5
  assert.ok(results.every((n) => n === expected))
  if (kind === 'deep') data[0].account.profile.preferences.display.metrics.daily.total.value = '1'
  else data[0].price++
  api.flushSync()
  assert.equal(results[0], kind === 'deep' ? '1' : expected + 1)
  assert.equal(results[1], expected)
  assert.equal(rows.length, data.length)
  stop()
  return bytes
}
const workloads = {}
for (const kind of Object.keys(read)) {
  const samples = { before: [], bingo: [] }
  for (let i = -meta.warmups; i < meta.rounds; i++) {
    for (const id of i % 2 ? ['before', 'bingo'] : ['bingo', 'before']) {
      const value = measure(builds[id], kind)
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
