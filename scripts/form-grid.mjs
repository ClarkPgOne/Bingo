// Change only the CSS of a fixed form. Keep layout experiments separate from
// the framework comparison, including on disk.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { cpus } from 'node:os'
import { firefox, webkit } from 'playwright'
import { launchPinned } from './pinned-browsers.mjs'
import { createBundler, median } from './bench-browser.mjs'

const output = resolve('test-results/browsers')
const windowed = process.argv.includes('--windowed')
const reportName = windowed ? 'form-grid-windowed' : 'form-grid'
const file = resolve(output, reportName + '.json')
const variants = ['native', 'bingo', 'native-grid', 'bingo-grid']
const orders = variants.map((_, i) => [0, 1, 3, 2].map((j) => variants[(i + j) % variants.length]))
const browsers = { firefox, webkit }
const viewport = { width: 1280, height: 800 }
const hash = (s) => createHash('sha256').update(s).digest('hex')
const stylesheet = readFileSync('packages/core/form.css', 'utf8')
// Apply the class rules to the fixture's form without changing any adapter.
const rules = (
  windowed ? stylesheet.replaceAll('.bingo-form-grid.bingo-form-windowed', '#app form') : stylesheet
).replaceAll('.bingo-form-grid', '#app form')
const drivers = { native: 'native.js', bingo: 'bingo.jsx' }
async function trial(browser, script, grid) {
  const page = await browser.newPage({ viewport })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  try {
    const css =
      '*{margin:0;padding:0}body{font:14px/18px Arial}#app{overflow-wrap:anywhere}' +
      (grid ? rules : '')
    await page.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers: {
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'require-corp',
          'Cache-Control': 'no-store',
        },
        body: '<!doctype html><meta charset="utf-8"><style>' + css + '</style><div id="app"></div>',
      }),
    )
    await page.goto('http://127.0.0.1/form-layout')
    await page.addScriptTag({ content: script })
    await page.bringToFront()
    const data = await page.evaluate(async () => {
      await suite.verify('form', 24)
      suite.mount('form')
      const form = document.querySelector('form')
      const display = getComputedStyle(form).display
      const visibility = getComputedStyle(form.querySelector('label')).contentVisibility
      const supported =
        CSS.supports('content-visibility: auto') &&
        CSS.supports('contain-intrinsic-block-size: auto 1.5rem')
      const fields = form.querySelectorAll('input')
      const visible = Array.from(fields).filter((el) => el.getClientRects().length).length
      // Layout containment can give each input a different offset parent.
      // Count columns in viewport coordinates across all labels.
      const columns = new Set(Array.from(fields, (el) => el.getBoundingClientRect().left)).size
      const overflow = document.documentElement.scrollWidth > innerWidth
      suite.dispose()
      await suite.warm('form', 320, 24)
      const frames = await suite.frames('form', 12, 90, 24)
      if (document.querySelector('#app').childNodes.length) throw Error('Form cleanup failed')
      return { display, visibility, supported, visible, columns, overflow, ...frames }
    })
    assert.deepEqual(errors, [])
    return data
  } finally {
    await page.close()
  }
}

async function measure() {
  const bundle = createBundler(resolve('benchmarks/complex'), drivers, null, {
    entry: resolve('benchmarks/browsers/harness.js'),
  })
  const scripts = { native: await bundle('native'), bingo: await bundle('bingo') }
  const result = {
    date: new Date().toISOString(),
    cpu: cpus()[0].model,
    viewport,
    orders,
    stylesheet: hash(stylesheet),
    windowed,
    bundles: { native: hash(scripts.native), bingo: hash(scripts.bingo) },
    browsers: {},
  }
  for (const [name, launcher] of Object.entries(browsers)) {
    const browser = await launchPinned(launcher)
    try {
      const runs = []
      result.browsers[name] = { version: browser.version(), runs }
      for (const order of orders) {
        const run = {}
        for (const id of order) {
          const data = (run[id] = await trial(
            browser,
            scripts[id.split('-')[0]],
            id.endsWith('-grid'),
          ))
          console.log(name, runs.length + 1, id, fps(data.times).toFixed(1), 'FPS')
        }
        runs.push(run)
      }
    } finally {
      await browser.close()
    }
  }
  return result
}
const fps = (times) => (times.length * 1000) / times.reduce((a, b) => a + b, 0)

function report(data) {
  assert.equal(data.windowed ?? false, windowed)
  assert.deepEqual(data.orders, orders)
  assert.deepEqual(data.viewport, viewport)
  assert.equal(data.stylesheet, hash(stylesheet))
  for (const id of Object.keys(drivers)) assert.match(data.bundles[id], /^[a-f0-9]{64}$/)
  assert.notEqual(data.bundles.bingo, data.bundles.native)
  const lines = [
    windowed ? '# Optional grid with offscreen rendering' : '# Optional form layout comparison',
    '',
    data.date + ' · ' + data.cpu + ' · 1,280 × 800',
    '',
    'Each implementation keeps the same production JavaScript bundle and all 1,000 inputs. Only the grid variants apply the optional form stylesheet. Each of four orders runs on fresh pages, with every variant in each position once. Each trial updates 12 fields per frame, verifies the final validation state and records 90 loaded animation callback intervals. Slow intervals exceed 1.5 times the median of 24 idle intervals in that trial.',
    '',
    '| Browser | Variant | Median idle FPS | Median FPS | Worst FPS | Median P95 ms | Slow intervals |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: |',
  ]
  for (const name of Object.keys(browsers)) {
    const { runs, version } = data.browsers[name]
    assert.equal(runs.length, orders.length)
    runs.forEach((run, i) => assert.deepEqual(Object.keys(run), orders[i]))
    for (const id of ['native', 'native-grid', 'bingo', 'bingo-grid']) {
      const rates = [],
        idle = [],
        p95 = []
      let slow = 0
      for (const run of runs) {
        const trial = run[id]
        if (trial.supported) {
          assert.equal(trial.visibility, windowed && id.endsWith('-grid') ? 'auto' : 'visible')
        }
        assert.equal(trial.visible, 1000)
        assert.equal(trial.overflow, false)
        assert.equal(trial.display, id.endsWith('-grid') ? 'grid' : 'block')
        assert.ok(trial.columns > 1)
        assert.equal(trial.times.length, 90)
        assert.equal(trial.workTimes.length, 90)
        assert.equal(trial.idle.length, 24)
        assert.ok([...trial.times, ...trial.idle].every((t) => Number.isFinite(t) && t > 0))
        assert.ok(trial.workTimes.every((t, i) => t >= 0 && t <= trial.times[i]))
        rates.push(fps(trial.times))
        idle.push(fps(trial.idle))
        p95.push([...trial.times].sort((a, b) => a - b)[Math.ceil(0.95 * trial.times.length) - 1])
        const budget = 1.5 * median(trial.idle)
        slow += trial.times.filter((t) => t > budget).length
      }
      const label =
        (id.startsWith('native') ? 'Native JS' : 'BingoX') + (id.endsWith('-grid') ? ' + grid' : '')
      const row = [
        (name === 'webkit' ? 'WebKit ' : 'Firefox ') + version,
        label,
        median(idle).toFixed(1),
        median(rates).toFixed(1),
        Math.min(...rates).toFixed(1),
        median(p95).toFixed(2),
        slow + ' / 360',
      ]
      lines.push('| ' + row.join(' | ') + ' |')
    }
  }
  lines.push(
    '',
    'This is a layout experiment. The grid changes field placement, wrapping and the number of visible rows. Results describe foreground callbacks in desktop automation. Device presentation and native keyboard handling remain unmeasured. See the [raw samples and bundle hashes](' +
      reportName +
      '.json).',
    '',
  )
  return lines.join('\n')
}
const verify = process.argv.includes('--verify')
const data = verify ? JSON.parse(readFileSync(file, 'utf8')) : await measure()
const markdown = report(data)
mkdirSync(output, { recursive: true })
if (!verify) writeFileSync(file, JSON.stringify(data) + '\n')
writeFileSync(resolve(output, reportName + '.md'), markdown)
console.log('Verified 2,880 loaded intervals across 32 form layout trials')
