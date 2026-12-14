// Measure setup separately from creating DOM nodes or wrapping nested records.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { chromium, firefox, webkit } from 'playwright'
import { compile } from '../benchmarks/browsers/baseline-compiler.js'
import { createBundler, median } from './bench-browser.mjs'

const base = resolve('benchmarks/browsers')
const snapshot = { compile, runtime: resolve(base, 'baseline-runtime.js') }
const bundle = createBundler(base, {}, null, { entry: resolve(base, 'setup-bingo.jsx'), snapshot })
const ids = ['before', 'bingo']
const scripts = Object.fromEntries(await Promise.all(ids.map(async (id) => [id, await bundle(id)])))
const meta = {
  date: new Date().toISOString(),
  baseline: readFileSync(snapshot.runtime, 'utf8').match(/^\/\/ Frozen from Bingo ([a-f\d]+)/)?.[1],
  count: 32768,
  passes: 16,
  warmups: 4,
  rounds: 12,
  units:
    'Microseconds per operation. Each trial runs 16 component passes or one effect pass over 32,768 prebuilt signals. Medians of trial means.',
  bundles: Object.fromEntries(
    ids.map((id) => [id, createHash('sha256').update(scripts[id]).digest('hex')]),
  ),
}
const browsers = {}
const chrome = existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
for (const [key, driver] of Object.entries({ chrome: chromium, firefox, webkit })) {
  const browser = await driver.launch(key === 'chrome' && chrome ? { channel: 'chrome' } : {})
  try {
    const errors = []
    const data = (browsers[key] = { version: browser.version() })
    for (const kind of ['component', 'subscription']) {
      const pages = {}
      const samples = { before: [], bingo: [] }
      for (const id of ids) {
        const page = (pages[id] = await browser.newPage())
        page.on('pageerror', (err) => errors.push(err.message))
        await page.route('**/*', (route) =>
          route.fulfill({
            contentType: 'text/html',
            headers: {
              'Cross-Origin-Opener-Policy': 'same-origin',
              'Cross-Origin-Embedder-Policy': 'require-corp',
            },
            body: '<!doctype html><div></div>',
          }),
        )
        await page.goto('http://127.0.0.1/setup/' + kind + '/' + id)
        await page.addScriptTag({ content: scripts[id] })
      }
      for (let round = -meta.warmups; round < meta.rounds; round++) {
        for (const id of round % 2 ? ['bingo', 'before'] : ids) {
          const page = pages[id]
          await page.bringToFront()
          const value = await page.evaluate(
            ({ kind, count, passes }) => suite.sample(kind, count, passes),
            { kind, count: meta.count, passes: meta.passes },
          )
          if (errors.length) throw Error(errors.join('\n'))
          if (round >= 0) samples[id].push(value)
        }
      }
      const medianUs = Object.fromEntries(ids.map((id) => [id, median(samples[id])]))
      data[kind] = { samples, medianUs }
      console.log(key, kind, medianUs)
      for (const page of Object.values(pages)) await page.close()
    }
  } finally {
    await browser.close()
  }
}
writeFileSync('benchmarks/results/setup.json', JSON.stringify({ meta, browsers }, null, 2) + '\n')
