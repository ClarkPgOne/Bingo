// Independent Firefox repeatability study. Never overwrite the main browser report.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { resolve } from 'node:path'
import { firefox } from 'playwright'
import { compile } from '../benchmarks/browsers/baseline-compiler.js'
import { createBundler, median } from './bench-browser.mjs'

const quick = process.argv.includes('--quick')
const root = resolve(import.meta.dirname, '..')
const drivers = {
  native: 'native.js',
  before: 'bingo.jsx',
  bingo: 'bingo.jsx',
  react: 'react.jsx',
  vue: 'vue.js',
  solid: 'solid.jsx',
}
const ids = Object.keys(drivers)
const snapshot = { compile, runtime: resolve(root, 'benchmarks/browsers/baseline-runtime.js') }
const revision = (path) =>
  readFileSync(path, 'utf8').match(/^\/\/ Frozen from Bingo ([a-f\d]+)/)?.[1]
const baseline = revision(snapshot.runtime)
if (!baseline || baseline !== revision(resolve(root, 'benchmarks/browsers/baseline-compiler.js')))
  throw Error('Expected matching frozen compiler and runtime revisions')
const bundle = createBundler(resolve(root, 'benchmarks/complex'), drivers, null, {
  entry: resolve(root, 'benchmarks/browsers/harness.js'),
  snapshot,
})
const scripts = Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await bundle(id)])))
const version = (name) =>
  JSON.parse(readFileSync(resolve(root, 'node_modules', name, 'package.json'), 'utf8')).version

// A six-treatment Williams design. Across rounds every implementation occupies every
// position once, and each ordered pair of neighbors occurs once within a round.
const orders = Array.from({ length: quick ? 1 : 6 }, (_, i) =>
  [0, 1, 5, 2, 4, 3].map((offset) => ids[(i + offset) % ids.length]),
)
const meta = {
  date: new Date().toISOString(),
  baseline,
  quick,
  cpu: cpus()[0].model,
  platform: process.platform,
  arch: process.arch,
  browser: 'Firefox',
  versions: {
    playwright: version('playwright'),
    react: version('react'),
    reactDOM: version('react-dom'),
    vue: version('vue'),
    solid: version('solid-js'),
  },
  viewport: { width: 1280, height: 800 },
  scene: 'tree',
  rounds: orders.length,
  orders,
  preparation: {
    verifySteps: 24,
    warmups: quick ? 1 : 3,
    rounds: quick ? 3 : 9,
    steps: quick ? 96 : 4096,
    layouts: quick ? 12 : 160,
  },
  idleWarmups: 5,
  idleCount: quick ? 8 : 24,
  frameWarmups: 8,
  frameCount: quick ? 12 : 90,
  frameWork: 128,
  units: 'Intervals and work in ms. FPS counts foreground animation callbacks per second.',
  statistics:
    'Per trial, FPS is 1000 divided by mean interval. P95 uses nearest rank. Slow intervals exceed 1.5 times the trial’s median idle interval. Median and worst values summarize whole trials independently. Slow counts include every measured interval.',
  bundles: Object.fromEntries(
    ids.map((id) => [id, createHash('sha256').update(scripts[id]).digest('hex')]),
  ),
}

const fps = (times) => (1000 * times.length) / times.reduce((sum, t) => sum + t, 0)
function stats({ idle, times, workTimes }) {
  const sorted = [...times].sort((a, b) => a - b)
  const limit = 1.5 * median(idle)
  return {
    idleFps: fps(idle),
    fps: fps(times),
    p95Ms: sorted[Math.ceil(0.95 * sorted.length) - 1],
    medianWorkMs: median(workTimes),
    longestMs: sorted.at(-1),
    slowCount: times.filter((t) => t > limit).length,
  }
}

const html =
  '<!doctype html><meta charset="utf-8"><style>*{margin:0;padding:0}body{font:14px/18px Arial}#app{overflow-wrap:anywhere}</style><div id="app"></div>'
async function trial(browser, id) {
  const page = await browser.newPage({ viewport: meta.viewport })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  try {
    await page.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers: {
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cache-Control': 'no-store',
        },
        body: html,
      }),
    )
    await page.goto('http://127.0.0.1/bingo-bench', { waitUntil: 'domcontentloaded' })
    await page.addScriptTag({ content: scripts[id] })
    // Reproduce the main study's final document. Earlier cold samples had separate
    // globals. The shared verifier checks the full tree, node identity and teardown.
    await page.evaluate(() => suite.cold('tree'))
    await page.evaluate((n) => suite.verify('tree', n), meta.preparation.verifySteps)
    await page.bringToFront()
    await page.evaluate(async ({ warmups, rounds, steps, layouts }) => {
      for (let i = -warmups; i < rounds; i++) await suite.warm('tree', steps, layouts)
    }, meta.preparation)
    // The same harness verifies every final leaf against the last 1,024 updates.
    // It waits for the callback after the last batch before ending measurement.
    const frames = await page.evaluate(async ({ frameWork, frameCount, idleCount }) => {
      const result = await suite.frames('tree', frameWork, frameCount, idleCount)
      if (document.getElementById('app').hasChildNodes()) throw Error('Tree still mounted')
      return result
    }, meta)
    if (errors.length) throw Error(errors.join('\n'))
    return { ...frames, stats: stats(frames) }
  } finally {
    await page.close()
  }
}

const samples = []
const browser = await firefox.launch()
try {
  meta.version = browser.version()
  for (const order of orders) {
    const round = {}
    for (const id of order) {
      const sample = (round[id] = await trial(browser, id))
      console.log('Firefox tree', samples.length + 1, id, sample.stats.fps.toFixed(2), 'FPS')
    }
    samples.push(round)
  }
} finally {
  await browser.close()
}

const summary = {}
for (const id of ids) {
  const trials = samples.map((round) => round[id].stats)
  const values = (field) => trials.map((t) => t[field])
  const slowCount = values('slowCount').reduce((sum, n) => sum + n, 0)
  summary[id] = {
    medianIdleFps: median(values('idleFps')),
    medianFps: median(values('fps')),
    worstFps: Math.min(...values('fps')),
    medianP95Ms: median(values('p95Ms')),
    worstP95Ms: Math.max(...values('p95Ms')),
    medianWorkMs: median(values('medianWorkMs')),
    longestMs: Math.max(...values('longestMs')),
    slowCount,
    slowPct: (100 * slowCount) / (trials.length * meta.frameCount),
    roundsWithSlowFrames: trials.filter((t) => t.slowCount > 0).length,
  }
}
const folder = resolve(root, quick ? 'test-results' : 'benchmarks/results')
mkdirSync(folder, { recursive: true })
writeFileSync(
  resolve(folder, 'frame-jitter.json'),
  JSON.stringify({ meta, samples, summary }) + '\n',
)
console.table(summary)
