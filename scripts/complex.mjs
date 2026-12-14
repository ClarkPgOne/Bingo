import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { createSuite, median } from './bench-browser.mjs'
import { compile } from '../benchmarks/complex/before-compiler.js'

const drivers = {
  native: 'native.js',
  before: 'bingo.jsx',
  bingo: 'bingo.jsx',
  record: 'bingo.jsx',
  react: 'react.jsx',
  vue: 'vue.js',
  solid: 'solid.jsx',
}
const isolate = createSuite(resolve('benchmarks/complex'), drivers, compile)
const quick = process.argv.includes('--quick')
const only = process.argv
  .find((a) => a.startsWith('--only='))
  ?.slice(7)
  .split(',')
const ids = only || Object.keys(drivers).filter((id) => id !== 'record')
if (ids.some((id) => !Object.hasOwn(drivers, id))) throw Error('Unknown benchmark adapter')
const config = {
  warmups: quick ? 2 : 4,
  rounds: quick ? 3 : 11,
  steps: quick ? 8 : 24,
  memoryRounds: quick ? 2 : 5,
  cycles: quick ? 10 : 300,
  interval: quick ? 5 : 25,
  warmupCycles: quick ? 3 : 25,
  liveUpdates: quick ? 200 : 10000,
  liveInterval: quick ? 100 : 1000,
  liveWarmup: quick ? 40 : 1000,
}
const average = (a) => a.reduce((x, y) => x + y, 0) / a.length
const ms = (n) => Number(n.toFixed(6))
function summarize({ timings, memory }) {
  const times = timings.flatMap((t) => t.commit).sort((a, b) => a - b)
  const delta = (key, field) => median(memory.map((r) => r[key][field] - r.base[field]))
  return {
    mount: ms(median(timings.map((t) => t.mount))),
    update: ms(median(timings.map((t) => average(t.commit)))),
    p95: ms(times[Math.ceil(times.length * 0.95) - 1]),
    layout: ms(median(timings.map((t) => average(t.layout)))),
    unmount: ms(median(timings.map((t) => t.unmount))),
    heap: delta('mounted', 'js'),
    retained: delta('after', 'js'),
    nodes: delta('after', 'nodes'),
    listeners: delta('after', 'listeners'),
  }
}
async function memoryTrial(ctx, scene) {
  const base = await ctx.heap()
  await ctx.run('suite.mount("' + scene + '");document.body.offsetHeight')
  const mounted = await ctx.heap()
  await ctx.run('suite.finish()')
  await ctx.run('suite.settle()')
  const after = await ctx.heap()
  return { base, mounted, after }
}
async function timeScene(browser, scene) {
  const participants = scene === 'deep' && !only ? Object.keys(drivers) : ids
  const raw = {},
    summary = {},
    contexts = {}
  const measure = 'suite.measure("' + scene + '",' + config.steps + ')'
  for (const id of participants) {
    const ctx = (contexts[id] = await isolate(browser, id))
    raw[id] = { timings: [], memory: [] }
    await ctx.run('suite.verify("' + scene + '",24)')
    for (let i = 0; i < config.warmups; i++) await ctx.run(measure)
  }
  for (let r = 0; r < config.rounds; r++) {
    for (let i = 0; i < participants.length; i++) {
      const id = participants[(i + r) % participants.length]
      const ctx = contexts[id]
      await ctx.page.bringToFront()
      raw[id].timings.push(await ctx.run(measure))
    }
  }
  for (const id of participants) {
    const ctx = contexts[id]
    await ctx.page.bringToFront()
    await ctx.run('suite.settle()')
    for (let i = 0; i < config.memoryRounds; i++) raw[id].memory.push(await memoryTrial(ctx, scene))
    await ctx.page.close()
    const row = (summary[id] = summarize(raw[id]))
    console.log(
      scene,
      id,
      [row.mount, row.update, row.p95, row.layout, row.unmount].join(' '),
      (row.heap / 1048576).toFixed(3) + ' MiB',
      row.retained + ' B',
      row.nodes + ' nodes',
      row.listeners + ' listeners',
    )
  }
  return { raw, summary }
}

function trend(points) {
  const x = average(points.map((p) => p.cycle)),
    y = average(points.map((p) => p.heap))
  let xy = 0,
    xx = 0
  for (const point of points) {
    xy += (point.cycle - x) * (point.heap - y)
    xx += (point.cycle - x) ** 2
  }
  return ms(xy / xx)
}
async function stability(browser, live) {
  const steps = live ? config.liveUpdates : config.cycles
  const interval = live ? config.liveInterval : config.interval
  const raw = {},
    summary = {}
  for (const id of ids) {
    const ctx = await isolate(browser, id)
    const samples = (raw[id] = [])
    if (live) {
      await ctx.run('suite.mount("deep")')
      await ctx.run('suite.sustain(' + config.liveWarmup + ')')
    } else await ctx.run('suite.churn(' + config.warmupCycles + ')')
    for (let cycle = 0; cycle <= steps; cycle += interval) {
      if (cycle) await ctx.run((live ? 'suite.sustain(' : 'suite.churn(') + interval + ')')
      await ctx.run('suite.settle()')
      samples.push({ cycle, ...(await ctx.heap()) })
    }
    if (live) await ctx.run('suite.verifySustained();suite.dispose()')
    await ctx.page.close()
    const base = samples[0]
    const points = samples.map((s) => ({
      cycle: s.cycle,
      heap: s.js - base.js,
      nodes: s.nodes - base.nodes,
      listeners: s.listeners - base.listeners,
    }))
    const slope = trend(points)
    summary[id] = { points, slope }
    console.log(live ? 'live' : 'churn', id, points.at(-1), slope.toFixed(1) + ' B/cycle')
  }
  return { raw, summary }
}

const browser = await chromium.launch(
  existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    ? { channel: 'chrome' }
    : {},
)
try {
  const version = (name) =>
    JSON.parse(readFileSync('node_modules/' + name + '/package.json', 'utf8')).version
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
  console.log(
    'Chrome',
    meta.browser,
    'mount, update, update p95, update with layout, unmount (ms), heap, residuals',
  )
  const summary = {},
    raw = {}
  for (const scene of ['tree', 'deep', 'form', 'stability', 'live']) {
    const result =
      scene === 'stability' || scene === 'live'
        ? await stability(browser, scene === 'live')
        : await timeScene(browser, scene)
    raw[scene] = result.raw
    summary[scene] = result.summary
  }
  const dir = quick || only ? 'test-results/complex' : 'benchmarks/results'
  mkdirSync(dir, { recursive: true })
  writeFileSync(dir + '/complex.json', JSON.stringify({ meta, summary }, null, 2) + '\n')
  writeFileSync(dir + '/complex-samples.json', JSON.stringify({ meta, raw }, null, 2) + '\n')
  console.log('Saved to', dir)
} finally {
  await browser.close()
}
