// Balance engine warmup and test order. Every timing gets a new global object.
import { chromium, firefox, webkit } from 'playwright'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cpus } from 'node:os'
import { createBundler, median } from './bench-browser.mjs'
import { compile } from '../benchmarks/browsers/baseline-compiler.js'

const orders = [
  ['native', 'before', 'bingo'],
  ['before', 'bingo', 'native'],
  ['bingo', 'native', 'before'],
  ['native', 'bingo', 'before'],
  ['bingo', 'before', 'native'],
  ['before', 'native', 'bingo'],
]
const ids = orders[0]
const bundle = createBundler(
  resolve('benchmarks/complex'),
  {
    before: 'bingo.jsx',
    bingo: 'bingo.jsx',
    native: 'native.js',
  },
  null,
  {
    entry: resolve('benchmarks/browsers/harness.js'),
    snapshot: { compile, runtime: resolve('benchmarks/browsers/baseline-runtime.js') },
  },
)
const scripts = Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await bundle(id)])))
const meta = {
  date: new Date().toISOString(),
  cpu: cpus()[0].model,
  platform: process.platform,
  arch: process.arch,
  rounds: orders.length * 5,
  orders,
  viewport: { width: 1280, height: 800 },
  units: 'Milliseconds to the DOM commit in a new document. Ratios use the medians.',
  bundles: Object.fromEntries(
    ids.map((id) => [id, createHash('sha256').update(scripts[id]).digest('hex')]),
  ),
}
const browsers = {}
const chrome = existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
for (const [engine, driver] of Object.entries({ chrome: chromium, firefox, webkit })) {
  const browser = await driver.launch(engine === 'chrome' && chrome ? { channel: 'chrome' } : {})
  try {
    const errors = []
    const page = await browser.newPage({ viewport: meta.viewport })
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers: {
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cache-Control': 'no-store',
        },
        body: '<!doctype html><meta charset="utf-8"><style>*{margin:0;padding:0}body{font:14px/18px Arial}#app{overflow-wrap:anywhere}</style><div id="app"></div>',
      }),
    )
    const samples = []
    for (let i = 0; i < meta.rounds; i++) {
      const trial = {}
      for (const id of orders[i % orders.length]) {
        await page.goto('http://127.0.0.1/tree?trial=' + i + '&build=' + id, {
          waitUntil: 'domcontentloaded',
        })
        await page.addScriptTag({ content: scripts[id] })
        trial[id] = await page.evaluate(async () => {
          const value = suite.cold('tree')
          // Check shape, updates, identity and teardown after the timed mount.
          await suite.verify('tree', 2)
          return value.cold
        })
        if (errors.length) throw Error(errors.join('\n'))
      }
      samples.push(trial)
    }
    const medianMs = Object.fromEntries(ids.map((id) => [id, median(samples.map((t) => t[id]))]))
    if (!medianMs.native) throw Error('Native median below clock resolution')
    const ratio = medianMs.bingo / medianMs.native
    browsers[engine] = { version: browser.version(), samples, medianMs, ratio }
    console.log(engine, medianMs, ratio.toFixed(2) + 'x native')
  } finally {
    await browser.close()
  }
}
const output = process.argv.includes('--local') ? 'test-results/browsers' : 'benchmarks/results'
mkdirSync(output, { recursive: true })
writeFileSync(output + '/tree.json', JSON.stringify({ meta, browsers }, null, 2) + '\n')
