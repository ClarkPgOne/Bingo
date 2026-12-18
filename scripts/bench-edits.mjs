import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { resolve } from 'node:path'
import { chromium } from 'playwright'
import { launchPinned } from './pinned-browsers.mjs'
import { createBundler, median } from './bench-browser.mjs'

const trials = process.argv.includes('--long') ? 48 : 12
const workload = { count: 10_000, warmups: 8, rounds: 24 }
const drivers = { native: 'native.js', bingo: 'bingo.jsx' }
const ids = Object.keys(drivers)
const kinds = ['numeric', 'string']
const bundle = createBundler(resolve('benchmarks/compare'), drivers, null, {
  entry: resolve('scripts/list-edits.js'),
})
const scripts = {}
const sha256 = {}
for (const id of ids) {
  scripts[id] = await bundle(id)
  sha256[id] = createHash('sha256').update(scripts[id]).digest('hex')
}

const samples = []
const browser = await launchPinned(chromium)
const chrome = browser.version()
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  const errors = []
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
      body: '<!doctype html><meta charset="utf-8"><style>*{padding:0;margin:0}ul{list-style:none}li{font:14px/20px Arial;height:20px;white-space:nowrap}</style><div id="app"></div>',
    }),
  )

  // Cross both orders in each group of four trials. Keep one fresh document per sample.
  for (let trial = 0; trial < trials; trial++) {
    const order = trial % 2 ? ids.slice().reverse() : ids
    for (const kind of trial % 4 >= 2 ? kinds.slice().reverse() : kinds) {
      for (const id of order) {
        await page.goto('http://127.0.0.1/edits/' + samples.length, {
          waitUntil: 'domcontentloaded',
        })
        await page.addScriptTag({ content: scripts[id] })
        await page.bringToFront()
        const result = await page.evaluate((options) => suite.run(options), { kind, ...workload })
        if (errors.length) throw Error(errors.join('\n'))
        samples.push({ trial, kind, id, ...result })
      }
    }
  }
} finally {
  await browser.close()
}

const medians = []
for (const kind of kinds) {
  for (const id of ids) {
    const rows = samples.filter((row) => row.kind === kind && row.id === id)
    medians.push({
      kind,
      id,
      commitPerUpdateMs: median(rows.map((row) => row.commitPerUpdateMs)),
      totalPerUpdateMs: median(rows.map((row) => row.totalPerUpdateMs)),
    })
  }
}
const environment = {
  chrome,
  node: process.version,
  platform: process.platform,
  arch: process.arch,
  cpu: cpus()[0]?.model,
}
const output = 'test-results/list-edits.json'
mkdirSync('test-results', { recursive: true })
writeFileSync(
  output,
  JSON.stringify({ environment, sha256, trials, workload, medians, samples }, null, 2) + '\n',
)
console.table(medians)
console.log('Raw samples written to ' + output)
