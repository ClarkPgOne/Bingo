import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { cpus } from 'node:os'
import { chromium } from 'playwright'
import { createSuite, median } from './bench-browser.mjs'

const quick = process.argv.includes('--quick')
const only = process.argv
  .find((arg) => arg.startsWith('--only='))
  ?.slice(7)
  .split(',')
const base = resolve('benchmarks/compare')
const read = (name) => readFileSync(name, 'utf8')
const drivers = {
  native: 'native.js',
  before: 'before.js',
  bingo: 'bingo.jsx',
  react: 'react.jsx',
  vue: 'vue.js',
  solid: 'solid.jsx',
}
const ids = only ?? Object.keys(drivers)
const config = {
  warmups: quick ? 2 : 4,
  rounds: quick ? 3 : 11,
  memoryRounds: quick ? 2 : 5,
  cycles: quick ? 2 : 5,
  cases: quick ? [10000] : [1000, 10000, '10000-string'],
}

const isolate = createSuite(base, drivers)
const metrics = ['mount', 'update', 'swap', 'unmount']
function summarize({ timings, memory, moves }) {
  const times = Object.fromEntries(
    metrics.map((k) => [
      k,
      Object.fromEntries(
        ['commit', 'total'].map((field) => {
          const samples = timings.map((row) => row[k][field])
          return [field, Number(median(samples).toFixed(3))]
        }),
      ),
    ]),
  )
  const delta = (key, field) => median(memory.map((r) => r[key][field] - r.base[field]))
  return {
    ...times,
    moves,
    embedder: delta('mounted', 'embedder'),
    heap: delta('mounted', 'js'),
    changedHeap: delta('changed', 'js'),
    retained: delta('after', 'js'),
    nodes: delta('mounted', 'nodes'),
    retainedNodes: delta('after', 'nodes'),
    retainedListeners: delta('after', 'listeners'),
  }
}
async function memoryTrial(ctx, n) {
  const base = await ctx.heap()
  await ctx.run('suite.mount(' + n + ');document.body.offsetHeight')
  const mounted = await ctx.heap()
  await ctx.run('suite.change().then(()=>document.body.offsetHeight)')
  const changed = await ctx.heap()
  await ctx.run('suite.unmount()')
  for (let i = 1; i < config.cycles; i++) {
    await ctx.run(
      '(async()=>{suite.mount(' + n + ');await suite.change();await suite.unmount()})()',
    )
  }
  await ctx.run('new Promise(done=>setTimeout(()=>done(document.body.offsetHeight),20))')
  const after = await ctx.heap()
  return { base, mounted, changed, after }
}
async function compare(browser, key) {
  const n = parseInt(key, 10)
  const contexts = new Map()
  const raw = {}
  for (const id of ids) {
    const ctx = await isolate(browser, id)
    contexts.set(id, ctx)
    await ctx.run('suite.configure(' + n + ',' + (typeof key === 'string') + ')')
    raw[id] = { timings: [], memory: [] }
    for (let i = 0; i < config.warmups; i++) await ctx.run('suite.measure(' + n + ')')
  }
  // Rotate the first adapter each round. No GC requests during timing runs.
  for (let round = 0; round < config.rounds; round++) {
    for (let i = 0; i < ids.length; i++) {
      const id = ids[(round + i) % ids.length]
      const ctx = contexts.get(id)
      await ctx.page.bringToFront()
      raw[id].timings.push(await ctx.run('suite.measure(' + n + ')'))
    }
  }
  const summary = {}
  for (const [id, ctx] of contexts) {
    await ctx.page.bringToFront()
    for (let i = 0; i < config.memoryRounds; i++) raw[id].memory.push(await memoryTrial(ctx, n))
    raw[id].moves = await ctx.run('suite.countMoves(' + n + ')')
    await ctx.page.close()
    const row = (summary[id] = summarize(raw[id]))
    console.log(
      key,
      id,
      metrics.map((k) => row[k].commit + '/' + row[k].total).join('  '),
      (row.heap / 1048576).toFixed(2) +
        ' MiB, residual ' +
        Math.round(row.retained / 1024) +
        ' KiB / ' +
        row.retainedNodes +
        ' nodes / ' +
        row.moves +
        ' moves',
    )
  }
  return { raw, summary }
}

const browser = await chromium.launch(
  existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    ? { channel: 'chrome' }
    : {},
)
try {
  const version = (name) => JSON.parse(read('node_modules/' + name + '/package.json')).version
  const meta = {
    date: new Date().toISOString(),
    browser: browser.version(),
    platform: process.platform,
    arch: process.arch,
    cpu: cpus()[0].model,
    versions: {
      react: version('react'),
      reactDOM: version('react-dom'),
      vue: version('vue'),
      solid: version('solid-js'),
      solidCompiler: version('babel-preset-solid'),
    },
    ...config,
  }
  const summary = {},
    raw = {}
  console.log(
    'Chromium',
    meta.browser,
    '| mount update swap unmount (commit/layout-inclusive ms), JS heap',
  )
  for (const size of config.cases) {
    const result = await compare(browser, size)
    summary[size] = result.summary
    raw[size] = result.raw
  }
  const dir = quick || only ? 'test-results/bench' : 'benchmarks/results'
  mkdirSync(dir, { recursive: true })
  writeFileSync(dir + '/summary.json', JSON.stringify({ meta, summary }, null, 2) + '\n')
  writeFileSync(dir + '/samples.json', JSON.stringify({ meta, raw }, null, 2) + '\n')
  console.log('Saved to ' + dir)
} finally {
  await browser.close()
}
