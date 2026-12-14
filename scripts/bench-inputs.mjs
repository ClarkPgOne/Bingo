// Run after npm run build:lib. The form and proxy workloads use separate documents.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { resolve } from 'node:path'
import { chromium, firefox, webkit } from 'playwright'
import { compile } from '../benchmarks/browsers/baseline-compiler.js'
import { FIELD_COUNT, path } from '../benchmarks/complex/model.js'
import { createBundler, median } from './bench-browser.mjs'

const root = resolve(import.meta.dirname, '..')
const ids = ['before', 'bingo']
const snapshot = { compile, runtime: resolve(root, 'benchmarks/browsers/baseline-runtime.js') }
const baseline = (file) =>
  readFileSync(file, 'utf8').match(/^\/\/ Frozen from Bingo ([a-f\d]+)/)?.[1]
const revision = baseline(snapshot.runtime)
if (!revision || revision !== baseline(resolve(root, 'benchmarks/browsers/baseline-compiler.js'))) {
  throw Error('Frozen compiler and runtime must come from the same revision')
}
const scripts = { before: {}, bingo: {} }
const meta = {
  date: new Date().toISOString(),
  baseline: revision,
  cpu: cpus()[0].model,
  platform: process.platform,
  arch: process.arch,
  fields: FIELD_COUNT,
  depth: path.length,
  steps: 3 * FIELD_COUNT,
  warmups: 3,
  rounds: 12,
  proxyGroups: 8,
  order: 'Alternate builds each round. Before runs first in measured round 1.',
  units: 'Microseconds per settled input. Milliseconds per 1,000 records for proxy setup.',
  bundles: { before: {}, bingo: {} },
}
for (const [workload, entry] of Object.entries({
  form: 'complex/harness.js',
  proxy: 'browsers/proxy.js',
})) {
  const bundle = createBundler(
    resolve(root, 'benchmarks/complex'),
    { before: 'bingo.jsx', bingo: 'bingo.jsx' },
    null,
    {
      entry: resolve(root, 'benchmarks', entry),
      snapshot,
    },
  )
  for (const id of ids) {
    const script = await bundle(id)
    scripts[id][workload] = script
    meta.bundles[id][workload] = createHash('sha256').update(script).digest('hex')
  }
}

// Keep a single mounted form per build, including across warmups. Verify separately
// that the native setter, bubbling input event and validation all work together.
async function prepareForm({ fields, steps }) {
  const host = document.getElementById('app')
  let bubbled = false
  host.addEventListener(
    'input',
    () => {
      bubbled = true
    },
    { once: true },
  )
  await suite.verify('form', 24)
  if (!bubbled) throw Error('Expected bubbling input events')
  suite.mount('form')
  const inputs = [...host.querySelectorAll('input')]
  const labels = [...host.querySelectorAll('span')]
  if (inputs.length !== fields || labels.length !== fields) throw Error('Incorrect field count')
  let filled = false
  // The shared harness targets the same field on adjacent odd/even steps. Run
  // all odd steps first, then all even steps, so every event changes validation.
  window.sampleInput = async () => {
    void host.offsetHeight
    const start = performance.now()
    for (let sweep = 0; sweep < steps / fields; sweep++) {
      filled = !filled
      const offset = filled ? 1 : 2
      for (let i = 0; i < fields; i++) await suite.update(2 * i + offset)
    }
    const elapsed = performance.now() - start
    const current = host.querySelectorAll('input')
    if (current.length !== fields) throw Error('Field count changed')
    for (let i = 0; i < fields; i++) {
      const step = 2 * i + (filled ? 1 : 2)
      const index = suite.fieldAt(step)
      const input = current[index]
      if (
        input !== inputs[index] ||
        input.nextElementSibling !== labels[index] ||
        input.value !== suite.inputAt(step) ||
        labels[index].textContent !== (filled ? 'Valid' : 'Empty')
      )
        throw Error('Stale input or validation at field ' + index)
    }
    return (elapsed * 1000) / steps
  }
}

async function collect(browser, workload, samples, orders) {
  const errors = []
  const pages = {}
  try {
    for (const id of ids) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
      pages[id] = page
      page.on('pageerror', (error) => errors.push(id + ': ' + error.message))
      await page.route('**/*', (route) =>
        route.fulfill({
          contentType: 'text/html',
          headers: {
            'Cross-Origin-Opener-Policy': 'same-origin',
            'Cross-Origin-Embedder-Policy': 'require-corp',
            'Cache-Control': 'no-store',
          },
          body: '<!doctype html><style>*{margin:0;padding:0}body{font:14px/18px Arial}</style><div id="app"></div>',
        }),
      )
      await page.goto('http://127.0.0.1/inputs/' + workload + '/' + id)
      await page.addScriptTag({ content: scripts[id][workload] })
      if (workload === 'form') await page.evaluate(prepareForm, meta)
    }
    for (let round = -meta.warmups; round < (orders?.length ?? meta.rounds); round++) {
      const order = orders?.[round] ?? (round % 2 ? ['bingo', 'before'] : ids)
      for (const id of order) {
        const page = pages[id]
        await page.bringToFront()
        if (workload === 'form') {
          const value = await page.evaluate(() => window.sampleInput())
          if (round >= 0) samples[id].inputUs.push(value)
        } else {
          // profile() generates fresh records before timing and tests the effect after timing.
          const value = await page.evaluate((groups) => suite.profile(groups), meta.proxyGroups)
          if (round >= 0) samples[id].proxyMs.push(value)
        }
      }
    }
    if (workload === 'form') {
      for (const page of Object.values(pages)) await page.evaluate(() => suite.dispose())
    }
    if (errors.length) throw Error(errors.join('\n'))
  } finally {
    await Promise.all(Object.values(pages).map((page) => page.close()))
  }
}

function summarize(samples) {
  const summary = {}
  for (const key of ['input', 'wrap', 'subscribe', 'total']) {
    const [before, bingo] = ids.map((id) =>
      median(key === 'input' ? samples[id].inputUs : samples[id].proxyMs.map((row) => row[key])),
    )
    summary[key === 'input' ? 'inputUs' : key + 'Ms'] = {
      before,
      bingo,
      improvementPct: before > 0 ? (100 * (before - bingo)) / before : null,
    }
  }
  return summary
}

// Three sweeps reverse the initial fill state. Keep each order for two
// consecutive trials so both builds run first in both phases equally often.
if (process.argv.includes('--webkit-order')) {
  const orders = Array.from({ length: 24 }, (_, i) => (i % 4 < 2 ? ids : ['bingo', 'before']))
  const browser = await webkit.launch()
  try {
    const samples = { before: { inputUs: [] }, bingo: { inputUs: [] } }
    await collect(browser, 'form', samples, orders)
    const summary = {}
    for (const id of ids) {
      const times = samples[id].inputUs
      const phase = (p) => median(times.filter((_, i) => i % 2 === p))
      const pairs = Array.from(
        { length: orders.length / 2 },
        (_, i) => (times[2 * i] + times[2 * i + 1]) / 2,
      )
      summary[id] = { clearFirst: phase(0), fillFirst: phase(1), balanced: median(pairs) }
    }
    console.table(summary)
    const result = {
      meta: {
        date: meta.date,
        baseline: revision,
        version: browser.version(),
        fields: meta.fields,
        steps: meta.steps,
        warmups: meta.warmups,
        orders,
        bundles: Object.fromEntries(ids.map((id) => [id, meta.bundles[id].form])),
        units:
          'Microseconds per committed input. Even zero-based rounds start by clearing. Balanced uses the median of adjacent two-round means.',
      },
      samples,
      summary,
    }
    writeFileSync(
      resolve(root, 'benchmarks/results/webkit-input-order.json'),
      JSON.stringify(result, null, 2) + '\n',
    )
  } finally {
    await browser.close()
  }
} else {
  const browsers = {}
  const chrome = existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  const names = { chrome: chrome ? 'Chrome' : 'Chromium', firefox: 'Firefox', webkit: 'WebKit' }
  for (const [engine, launcher] of Object.entries({ chrome: chromium, firefox, webkit })) {
    const browser = await launcher.launch(
      engine === 'chrome' && chrome ? { channel: 'chrome' } : {},
    )
    try {
      const samples = Object.fromEntries(ids.map((id) => [id, { inputUs: [], proxyMs: [] }]))
      await collect(browser, 'form', samples)
      await collect(browser, 'proxy', samples)
      const summary = summarize(samples)
      browsers[engine] = { name: names[engine], version: browser.version(), samples, summary }
      console.log(names[engine], browser.version(), '| median input and proxy setup costs')
      console.table(summary)
    } finally {
      await browser.close()
    }
  }
  mkdirSync(resolve(root, 'benchmarks/results'), { recursive: true })
  writeFileSync(
    resolve(root, 'benchmarks/results/inputs.json'),
    JSON.stringify({ meta, browsers }, null, 2) + '\n',
  )
}
