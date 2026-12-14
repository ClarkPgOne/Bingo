// Re-run the regression with a longer timing window and an older, pre-regression control.
import { chromium, firefox, webkit } from 'playwright'
import { mkdirSync, existsSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createBundler, median } from './bench-browser.mjs'
import { compile } from '../benchmarks/browsers/baseline-compiler.js'
import { compile as legacy } from '../benchmarks/browsers/legacy-compiler.js'
import { createHash } from 'node:crypto'

async function prepare(id, compiler) {
  const bundle = createBundler(
    resolve('benchmarks/complex'),
    { before: 'bingo.jsx', bingo: 'bingo.jsx' },
    null,
    {
      entry: resolve('benchmarks/complex/harness.js'),
      snapshot: {
        compile: compiler,
        runtime: resolve('benchmarks/browsers/' + id + '-runtime.js'),
      },
    },
  )
  return bundle(compiler ? 'before' : 'bingo')
}
const scripts = {
  legacy: await prepare('legacy', legacy),
  before: await prepare('baseline', compile),
  bingo: await prepare('current', null),
}
const ids = Object.keys(scripts)
const meta = {
  date: new Date().toISOString(),
  steps: 640,
  rounds: 12,
  warmups: 3,
  fields: 50,
  depth: 8,
  bundles: Object.fromEntries(
    ids.map((id) => [id, createHash('sha256').update(scripts[id]).digest('hex')]),
  ),
}
const browsers = {}
const chrome = existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
for (const [engine, driver] of Object.entries({ chrome: chromium, firefox, webkit })) {
  const browser = await driver.launch(engine === 'chrome' && chrome ? { channel: 'chrome' } : {})
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (r) =>
      r.fulfill({
        contentType: 'text/html',
        headers: {
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cache-Control': 'no-store',
        },
        body: '<!doctype html><style>*{margin:0;padding:0}body{font:14px/18px Arial}#app{overflow-wrap:anywhere}</style><div id="app"></div>',
      }),
    )
    const trials = Object.fromEntries(ids.map((id) => [id, []]))
    let nav = 0
    for (let r = 0; r < meta.rounds; r++)
      for (let k = 0; k < ids.length; k++) {
        const id = ids[(k + r) % ids.length]
        await page.goto('http://127.0.0.1/deep?document=' + ++nav, {
          waitUntil: 'domcontentloaded',
        })
        await page.addScriptTag({ content: scripts[id] })
        const sample = await page.evaluate(async ({ steps, warmups }) => {
          await suite.verify('deep', 24)
          suite.mount('deep')
          const host = document.getElementById('app')
          let step = 0
          for (let i = 0; i < warmups * steps; i++) await suite.update(++step)
          void host.offsetHeight
          const start = performance.now()
          for (let i = 0; i < steps; i++) await suite.update(++step)
          const elapsed = performance.now() - start
          const values = host.querySelectorAll('span')
          if (values.length !== 1000) throw Error('Incorrect record count')
          for (let i = 0; i < 1000; i++) {
            const last = step - ((step - (i % 20) + 20) % 20)
            if (values[i].textContent !== String(last)) throw Error('Stale value ' + i)
          }
          suite.dispose()
          return (elapsed * 1000) / steps
        }, meta)
        if (errors.length) throw Error(errors.join('\n'))
        trials[id].push(sample)
      }
    const medianUs = Object.fromEntries(ids.map((id) => [id, median(trials[id])]))
    browsers[engine] = { version: browser.version(), trials, medianUs }
    console.log(engine, medianUs)
  } finally {
    await browser.close()
  }
}
mkdirSync('benchmarks/results', { recursive: true })
writeFileSync(
  'benchmarks/results/deep-updates.json',
  JSON.stringify({ meta, browsers }, null, 2) + '\n',
)
