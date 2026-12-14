import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { cpus } from 'node:os'
import { createHash } from 'node:crypto'
import { chromium, firefox, webkit } from 'playwright'
import { createBundler, median } from './bench-browser.mjs'
import { renderers, resident, heap } from './renderer-memory.mjs'
import { compile } from '../benchmarks/browsers/baseline-compiler.js'

const drivers = {
  native: 'native.js',
  before: 'bingo.jsx',
  bingo: 'bingo.jsx',
  react: 'react.jsx',
  vue: 'vue.js',
  solid: 'solid.jsx',
}
const engines = { chrome: chromium, firefox, webkit }
const names = { chrome: 'Chrome', firefox: 'Firefox', webkit: 'WebKit' }
const scenes = ['form', 'tree', 'deep']
const quick = process.argv.includes('--quick')
const filter = (flag, values) => {
  const args = process.argv.find((arg) => arg.startsWith('--' + flag + '='))
  if (!args) return values
  const requested = args.split('=')[1].split(',')
  if (requested.some((id) => !values.includes(id))) throw Error('Invalid ' + flag)
  return [...new Set(requested)]
}
const ids = filter('only', Object.keys(drivers))
const browsers = filter('browser', Object.keys(engines))
const tests = filter('scene', scenes)
const heapOnly = process.argv.includes('--heap-only')
const partial = heapOnly || quick || ids.length < 6 || browsers.length < 3 || tests.length < 3
const dir = partial ? 'test-results/browsers' : 'benchmarks/results'
const chromeSystem = existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
const version = (name) =>
  JSON.parse(readFileSync('node_modules/' + name + '/package.json', 'utf8')).version
const meta = {
  date: new Date().toISOString(),
  cpu: cpus()[0].model,
  platform: process.platform,
  arch: process.arch,
  versions: {
    react: version('react'),
    reactDOM: version('react-dom'),
    vue: version('vue'),
    solid: version('solid-js'),
    playwright: version('playwright'),
  },
  coldRounds: quick ? 3 : 11,
  warmups: quick ? 1 : 3,
  rounds: quick ? 3 : 9,
  steps: quick ? { tree: 96, deep: 24, form: 32 } : { tree: 4096, deep: 160, form: 320 },
  layouts: quick ? { tree: 12, deep: 6, form: 6 } : { tree: 160, deep: 24, form: 24 },
  frameCount: quick ? 12 : 90,
  idleCount: quick ? 8 : 24,
  frameWork: { tree: 128, deep: 12, form: 12 },
  memoryRounds: quick ? 1 : 3,
  memoryCopies: quick ? 2 : 5,
  proxyGroups: quick ? 2 : 8,
}
const snapshot = { compile, runtime: resolve('benchmarks/browsers/baseline-runtime.js') }
const build = (entry) =>
  createBundler(resolve('benchmarks/complex'), drivers, null, {
    entry: resolve('benchmarks/browsers', entry),
    snapshot,
  })
const bundle = build('harness.js'),
  proxy = build('proxy.js')
const scripts = {},
  proxyScripts = {}
for (const id of ids) {
  scripts[id] = await bundle(id)
  if (id === 'bingo' || id === 'before') proxyScripts[id] = await proxy(id)
}
const average = (values) => values.reduce((a, b) => a + b, 0) / values.length
const round = (n) => Number(n.toFixed(6))
// A coarse timer can quantize a single mount to 0 or 1 ms. Average the middle samples.
function trimmed(values) {
  const count = Math.floor(values.length * 0.2)
  return round(average([...values].sort((a, b) => a - b).slice(count, values.length - count)))
}
const rate = (times) => round(1000 / average(times))
const rows = (samples, key) => samples.map((x) => x[key])
function summarize(sample) {
  const {
    cold,
    warm,
    rss,
    heap,
    frames: { times, idle, workTimes },
  } = sample
  const sorted = [...times].sort((a, b) => a - b)
  const result = {}
  for (const key of ['cold', 'coldLayout']) result[key] = trimmed(rows(cold, key))
  for (const key of ['mount', 'update', 'layout', 'unmount']) {
    const values = rows(warm, key)
    result[key] = trimmed(values)
    if (!result[key]) result[key] = round(average(values))
  }
  return {
    ...result,
    rss: rss.length ? median(rows(rss, 'delta')) : null,
    heap: heap.length ? median(rows(heap, 'delta')) : null,
    fps: rate(times),
    idle: rate(idle),
    frameP95: round(sorted[Math.ceil(times.length * 0.95) - 1]),
    slow: round((100 * times.filter((t) => t > 1.5 * median(idle)).length) / times.length),
    work: round(median(workTimes)),
  }
}

const html =
  '<!doctype html><meta charset="utf-8"><style>*{margin:0;padding:0}body{font:14px/18px Arial}#app{overflow-wrap:anywhere}</style><div id="app"></div>'
const origin = 'http://127.0.0.1/bingo-bench'
// Full navigation creates a new document, global object and framework instance on every sample.
// The bundle is executed before timing. Fetch and browser startup are outside the measurement.
async function open(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.route('**/*', (r) =>
    r.fulfill({
      status: 200,
      contentType: 'text/html',
      headers: {
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
        'Cache-Control': 'no-store',
      },
      body: html,
    }),
  )
  let nav = 0
  const check = () => {
    if (errors.length) throw Error(errors.join('\n'))
  }
  async function load(script) {
    await page.goto(origin + '?document=' + ++nav, { waitUntil: 'domcontentloaded' })
    await page.addScriptTag({ content: script })
    check()
  }
  return { page, load, check }
}
async function profile(browser, id) {
  const { page, load, check } = await open(browser)
  try {
    await load(proxyScripts[id])
    const values = await page.evaluate(({ warmups, rounds, proxyGroups }) => {
      for (let i = 0; i < warmups; i++) suite.profile(proxyGroups)
      return Array.from({ length: rounds }, () => suite.profile(proxyGroups))
    }, meta)
    check()
    const summary = Object.fromEntries(
      ['wrap', 'subscribe', 'total'].map((k) => [k, round(median(rows(values, k)))]),
    )
    return { values, summary }
  } finally {
    await page.close()
  }
}
// Use a dedicated, already-warmed realm for every JS heap comparison. A fresh navigation
// can otherwise charge pending loader garbage to the baseline of large bundles.
async function heapTrials(browser, id, scene) {
  const { page, load, check } = await open(browser)
  try {
    await load(scripts[id])
    await page.evaluate(async (scene) => {
      await suite.verify(scene, 4)
      for (let i = 0; i < 3; i++) suite.cold(scene)
    }, scene)
    const measurements = []
    for (let i = 0; i < meta.memoryRounds; i++) measurements.push(await heap(page, scene))
    check()
    return measurements
  } finally {
    await page.close()
  }
}
async function runCase(browser, engine, initial, id, scene) {
  const { page, load, check } = await open(browser)
  try {
    const sample = { cold: [], warm: [], heap: [], rss: [] }
    const fresh = () => load(scripts[id])
    for (let n = 0; n < meta.coldRounds; n++) {
      await fresh()
      sample.cold.push(await page.evaluate((scene) => suite.cold(scene), scene))
    }
    sample.isolated = await page.evaluate(() => self.crossOriginIsolated)
    await page.evaluate((scene) => suite.verify(scene, 24), scene)
    await page.bringToFront()
    sample.warm = await page.evaluate(
      async ({ scene, meta }) => {
        const values = []
        for (let i = -meta.warmups; i < meta.rounds; i++) {
          const value = await suite.warm(scene, meta.steps[scene], meta.layouts[scene])
          if (i >= 0) values.push(value)
        }
        return values
      },
      { scene, meta },
    )
    check()
    sample.frames = await page.evaluate(
      ({ scene, meta }) =>
        suite.frames(scene, meta.frameWork[scene], meta.frameCount, meta.idleCount),
      { scene, meta },
    )
    check()
    for (let n = 0; n < meta.memoryRounds; n++) {
      // Start the RSS trial in a fresh context to avoid measuring reused capacity from timings.
      const trial = await open(browser)
      try {
        await trial.load(scripts[id])
        const rss = await resident(trial.page, engine, initial, scene, meta.memoryCopies)
        if (rss) sample.rss.push(rss)
        trial.check()
      } finally {
        await trial.page.close()
      }
    }
    if (engine === 'chrome') sample.heap = await heapTrials(browser, id, scene)
    check()
    return sample
  } finally {
    await page.close()
  }
}

// Resume only a matching experiment. Navigation, app bundles, timing and memory protocols
// all participate in the fingerprint. Never silently mix measurements from different builds.
const fingerprint = createHash('sha256')
  .update(
    JSON.stringify([ids, tests, browsers, { ...meta, date: undefined }, scripts, proxyScripts]),
  )
  .update(readFileSync(import.meta.filename))
  .update(readFileSync('scripts/renderer-memory.mjs'))
  .digest('hex')
meta.fingerprint = fingerprint
const checkpoint = 'test-results/browsers/' + (partial ? 'partial' : 'progress') + '.json'
const prior = process.argv.includes('--resume')
  ? JSON.parse(readFileSync(checkpoint, 'utf8'))
  : null
if (prior && prior.fingerprint !== fingerprint)
  throw Error('Benchmark inputs changed. Start without --resume.')
if (prior) meta.date = prior.meta.date
const results = prior?.browsers ?? {},
  raw = prior?.raw ?? {}
mkdirSync(dir, { recursive: true })
mkdirSync('test-results/browsers', { recursive: true })
if (heapOnly) {
  const browser = await chromium.launch(chromeSystem ? { channel: 'chrome' } : {})
  try {
    const values = {}
    for (const scene of tests) {
      const group = (values[scene] = {})
      for (const id of ids) {
        const samples = (group[id] = await heapTrials(browser, id, scene))
        console.log(scene, id, rows(samples, 'delta'))
      }
    }
    writeFileSync(
      dir + '/heap.json',
      JSON.stringify({ meta, version: browser.version(), values }, null, 2) + '\n',
    )
  } finally {
    await browser.close()
  }
  process.exit(0)
}
for (const engine of browsers) {
  const initial = renderers(engine)
  const browser = await engines[engine].launch(
    engine === 'chrome' && chromeSystem ? { channel: 'chrome' } : {},
  )
  try {
    const info = {
      name: engine === 'chrome' && !chromeSystem ? 'Chromium' : names[engine],
      version: browser.version(),
    }
    console.log(info.name, info.version, '| cold / warm / update ms, RSS delta MiB, rAF / idle fps')
    if (results[engine] && results[engine].version !== info.version)
      throw Error('Browser version changed since checkpoint')
    const report = (results[engine] ??= { ...info, scenes: {}, proxy: {} })
    const engineData = (raw[engine] ??= { ...info, scenes: {}, proxy: {} })
    for (const id of ids.filter((id) => proxyScripts[id])) {
      if (report.proxy[id]) continue
      const { summary, values } = await profile(browser, id)
      report.proxy[id] = summary
      engineData.proxy[id] = values
      console.log('reactive', id, summary)
    }
    for (const [index, scene] of tests.entries()) {
      const group = (report.scenes[scene] ??= {})
      const samples = (engineData.scenes[scene] ??= {})
      for (let i = 0; i < ids.length; i++) {
        const id = ids[(i + index + browsers.indexOf(engine)) % ids.length]
        if (group[id]) continue
        const sample = (samples[id] = await runCase(browser, engine, initial, id, scene))
        const row = (group[id] = summarize(sample))
        console.log(
          engine,
          scene,
          id,
          row.cold,
          row.mount,
          row.update,
          row.rss === null ? 'n/a' : (row.rss / 1048576).toFixed(2),
          row.fps.toFixed(1),
          row.idle.toFixed(1),
        )
        writeFileSync(checkpoint, JSON.stringify({ fingerprint, meta, browsers: results, raw }))
      }
    }
  } finally {
    await browser.close()
  }
}
writeFileSync(dir + '/browsers-samples.json', JSON.stringify({ meta, raw }) + '\n')
writeFileSync(dir + '/browsers.json', JSON.stringify({ meta, browsers: results }, null, 2) + '\n')
console.log('Saved to', dir)
