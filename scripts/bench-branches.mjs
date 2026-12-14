// Separate structural edits from the original, single-leaf update workload.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { resolve } from 'node:path'
import { chromium, firefox, webkit } from 'playwright'
import { compile } from '../benchmarks/browsers/baseline-compiler.js'
import { createBundler, median } from './bench-browser.mjs'

const quick = process.argv.includes('--quick')
const drivers = {
  native: 'native.js',
  before: 'bingo.jsx',
  bingo: 'bingo.jsx',
  react: 'react.jsx',
  vue: 'vue.js',
  solid: 'solid.jsx',
}
const ids = Object.keys(drivers)
const snapshot = { compile, runtime: resolve('benchmarks/browsers/baseline-runtime.js') }
const baseline = readFileSync(snapshot.runtime, 'utf8').match(
  /^\/\/ Frozen from Bingo ([a-f\d]+)/,
)?.[1]
if (
  !baseline ||
  !readFileSync('benchmarks/browsers/baseline-compiler.js', 'utf8').startsWith(
    '// Frozen from Bingo ' + baseline + ' ',
  )
)
  throw Error('Snapshot mismatch')
const bundle = createBundler(resolve('benchmarks/branches'), drivers, null, { snapshot })
const scripts = Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await bundle(id)])))
const rounds = quick ? 1 : 6
const orders = Array.from({ length: rounds }, (_, i) =>
  [0, 1, 5, 2, 4, 3].map((offset) => ids[(i + offset) % ids.length]),
)
const meta = {
  date: new Date().toISOString(),
  baseline,
  quick,
  cpu: cpus()[0].model,
  platform: process.platform,
  arch: process.arch,
  viewport: { width: 1280, height: 800 },
  initialLeaves: 1024,
  branches: 64,
  warmupSteps: quick ? 8 : 128,
  steps: quick ? 67 : 256,
  rounds,
  orders,
  bundles: Object.fromEntries(
    ids.map((id) => [id, createHash('sha256').update(scripts[id]).digest('hex')]),
  ),
  units:
    'Microseconds per branch replacement, including data creation and DOM commit. Median of trial means.',
}
async function measure(page, id, trial) {
  await page.goto('http://127.0.0.1/branches?trial=' + trial + '&build=' + id, {
    waitUntil: 'domcontentloaded',
  })
  await page.addScriptTag({ content: scripts[id] })
  await page.bringToFront()
  return page.evaluate(async ({ warmupSteps, steps }) => {
    await suite.run(warmupSteps)
    if (!document.hidden && !document.getElementById('app').hasChildNodes()) {
      const value = await suite.run(steps)
      if (document.hidden || document.getElementById('app').hasChildNodes())
        throw Error('Invalid final page state')
      return value
    }
    throw Error('Invalid initial page state')
  }, meta)
}
const browsers = {}
const chrome = existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
for (const [engine, driver] of Object.entries({ chrome: chromium, firefox, webkit })) {
  const browser = await driver.launch(engine === 'chrome' && chrome ? { channel: 'chrome' } : {})
  try {
    const errors = []
    const page = await browser.newPage({ viewport: meta.viewport })
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })
    await page.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers: {
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cache-Control': 'no-store',
        },
        body: '<!doctype html><style>*{margin:0;padding:0}body{font:14px/18px Arial}#app{overflow-wrap:anywhere}</style><div id="app"></div>',
      }),
    )
    const samples = []
    for (const order of orders) {
      const trial = {}
      for (const id of order) {
        const value = await measure(page, id, samples.length)
        if (errors.length) throw Error(engine + '/' + id + ': ' + errors.join('\n'))
        if (!Number.isFinite(value) || value < 0) throw Error('Invalid timing: ' + value)
        trial[id] = value
      }
      samples.push(trial)
    }
    const medianUs = Object.fromEntries(ids.map((id) => [id, median(samples.map((t) => t[id]))]))
    browsers[engine] = { version: browser.version(), samples, medianUs }
    console.log(engine, medianUs)
  } finally {
    await browser.close()
  }
}
const folder = quick ? 'test-results' : 'benchmarks/results'
mkdirSync(folder, { recursive: true })
writeFileSync(folder + '/branches.json', JSON.stringify({ meta, browsers }, null, 2) + '\n')
