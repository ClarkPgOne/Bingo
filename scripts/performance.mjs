import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium, firefox, webkit } from 'playwright'
import { browserDetails, launchPinned } from './pinned-browsers.mjs'
import { legacyImports } from './bench-imports.mjs'

const engines = { chromium, firefox, webkit }
const allScenes = [
  'tree',
  'equal-numeric',
  'equal-string',
  'append-numeric',
  'append-string',
  'swap',
]
const hash = (text) => createHash('sha256').update(text).digest('hex')
const read = (file) => readFileSync(file, 'utf8')
const print = (path, data) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
}

const relative = 0.1
const absoluteMs = 0.02
const alpha = 0.0025 // Conservative family threshold for six workloads on three engines.

export function compare(samples, tickMs = 0) {
  const minDeltaMs = Math.max(absoluteMs, tickMs)
  const n = samples.length
  assert(n >= 12 && n <= 200 && n % 2 === 0, 'Use 12 to 200 paired trials, in both orders')
  const median = (key) => {
    const values = samples.map((row) => row[key]).sort((a, b) => a - b)
    assert(
      values.every((x) => Number.isFinite(x) && x >= 0),
      'Invalid sample',
    )
    const ms = (values[n / 2 - 1] + values[n / 2]) / 2
    assert(ms > 0, 'Median below clock resolution')
    return ms
  }
  const baseline = median('baseline')
  const current = median('current')
  const slower = (a, b) => b > a + Math.max(minDeltaMs, a * relative) + 1e-9
  const hits = samples.filter((s) => slower(s.baseline, s.current)).length
  // Exact upper tail under a 50/50 null. Zero and tied pairs remain in the denominator.
  let mass = 2 ** -n
  let p = 0
  for (let k = 0; k <= n; k++) {
    if (k >= hits) p += mass
    mass *= (n - k) / (k + 1)
  }
  return {
    baseline,
    current,
    ratio: current / baseline,
    minDeltaMs,
    hits,
    p: Math.min(p, 1),
    regression: slower(baseline, current) && p <= alpha,
  }
}

async function snapshot(source) {
  const path = (file) => resolve(source, file)
  const legacy = JSON.parse(read(path('packages/core/package.json'))).name === '@bingo/core'
  // A base checkout without its own installed workspace links must fail explicitly.
  for (const id of ['compiler', 'core', 'store', 'runtime-dom', 'scheduler', 'reactivity']) {
    const name = legacy ? '@bingo/' + id : id === 'core' ? 'bingox' : '@bingox/' + id
    assert.equal(
      realpathSync(path('node_modules/' + name + '/dist/index.js')),
      realpathSync(path('packages/' + id + '/dist/index.js')),
      'Wrong workspace for ' + id,
    )
  }
  // Use one set of fixtures in both checkouts. Each temporary module resolves
  // its compiler, runtime and build tools from the checkout being measured.
  const fixtures = [
    'tsconfig.base.json',
    'tsconfig.app.json',
    'benchmarks/tsconfig.json',
    'scripts/bench-browser.mjs',
    'scripts/bench-imports.mjs',
    'scripts/list-edits.js',
    'scripts/performance-swap.js',
    'benchmarks/browsers/harness.js',
    'benchmarks/complex/harness.js',
    'benchmarks/complex/model.js',
    'benchmarks/complex/bingo.jsx',
    'benchmarks/compare/bingo.jsx',
    'benchmarks/compare/model.js',
  ]
  const sources = Object.fromEntries(fixtures.map((name) => [name, read(name)]))
  const digest = hash(JSON.stringify(sources))
  const temp = mkdtempSync(path('.bingox-perf-'))
  const fixture = (file) => resolve(temp, file)
  try {
    for (const [name, code] of Object.entries(sources)) printSource(name, code)
    function printSource(name, code) {
      const file = fixture(name)
      mkdirSync(dirname(file), { recursive: true })
      // Hash the shared input above, before adapting imports for a pre-rename base.
      writeFileSync(file, legacy ? legacyImports(code) : code)
    }
    const { createBundler } = await import(pathToFileURL(fixture('scripts/bench-browser.mjs')))
    const bundle = (dir, entry) =>
      createBundler(fixture(dir), { bingo: 'bingo.jsx' }, null, { entry: fixture(entry) })('bingo')
    const tree = await bundle('benchmarks/complex', 'benchmarks/browsers/harness.js')
    const swap = await bundle('benchmarks/compare', 'scripts/performance-swap.js')
    // The runner checks isolation in Chromium and Firefox. WebKit may have
    // a coarse clock even with COOP and COEP headers.
    const edits = sources['scripts/list-edits.js'].replace(
      'document.hidden || !crossOriginIsolated',
      'document.hidden',
    )
    printSource('scripts/list-edits.js', edits)
    const append = await bundle('benchmarks/compare', 'scripts/list-edits.js')
    // Only the edit and its expected label differ for equal-length replacements.
    const adapter = sources['benchmarks/compare/bingo.jsx']
      .replace(
        '  return {\n    update() {',
        '  let odd = false\n  return {\n    update() {\n      odd = !odd',
      )
      .replace("+= '!'", "= label(i) + (odd ? 'A' : 'B')")
    const harness = edits.replace(
      "'!'.repeat(warmups + rounds)",
      "(warmups + rounds) % 2 ? 'A' : 'B'",
    )
    assert(
      adapter.includes('odd = !odd') &&
        adapter.includes("odd ? 'A'") &&
        harness.includes("% 2 ? 'A'"),
      'Unexpected edit fixture',
    )
    printSource('benchmarks/compare/bingo.jsx', adapter)
    printSource('scripts/list-edits.js', harness)
    const equal = await bundle('benchmarks/compare', 'scripts/list-edits.js')
    const scripts = { tree, append, equal, swap }
    const hashes = Object.fromEntries(Object.entries(scripts).map(([id, code]) => [id, hash(code)]))
    return { digest, hashes, scripts }
  } finally {
    rmSync(temp, { recursive: true, force: true })
  }
}

async function measure(name, builds, trials, scenes) {
  const system = name === 'chrome'
  const engine = system ? 'chromium' : name
  const browser = system
    ? await chromium.launch({ channel: 'chrome' })
    : await launchPinned(engines[engine])
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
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
    const samples = Object.fromEntries(scenes.map((scene) => [scene, []]))
    for (let trial = 0; trial < trials; trial++) {
      // Balance both build orders and vary workload position within the run.
      const order = trial % 2 ? ['current', 'baseline'] : ['baseline', 'current']
      const start = Math.floor(trial / 2) % scenes.length
      for (const scene of scenes.slice(start).concat(scenes.slice(0, start))) {
        const [test, kind] = scene.split('-')
        const pair = {}
        for (const id of order) {
          await page.goto('http://127.0.0.1/' + [scene, trial, id].join('/'), {
            waitUntil: 'domcontentloaded',
          })
          await page.addScriptTag({ content: builds[id].scripts[test] })
          await page.bringToFront()
          pair[id] = await page.evaluate(
            async ({ test, kind, engine, trial }) => {
              if (!self.crossOriginIsolated && engine !== 'webkit')
                throw Error('Expected cross-origin isolation')
              if (document.hidden) throw Error('Hidden document')
              if (test === 'tree') {
                const result = suite.cold('tree').cold
                await suite.verify('tree', 2)
                return result
              }
              if (test === 'swap') return suite.swap()
              const options = { kind, count: 10000, warmups: 8, rounds: 24 }
              const result = suite.run(options).commitPerUpdateMs
              // Validate the opposite final label once outside the timed sample.
              if (test === 'equal' && trial === 0) suite.run({ ...options, rounds: 25 })
              return result
            },
            { test, kind, engine, trial },
          )
          assert.deepEqual(errors, [])
        }
        samples[scene].push(pair)
      }
    }
    // WebKit can round elapsed time to whole milliseconds. One tick alone
    // should not flag the tree or a batched list measurement as a regression.
    const summary = Object.fromEntries(
      scenes.map((scene) => {
        const batch = scene === 'tree' ? 1 : scene === 'swap' ? 41 : 24
        return [scene, compare(samples[scene], engine === 'webkit' ? 1 / batch : 0)]
      }),
    )
    console.log(name, browser.version(), 'median milliseconds per operation')
    console.table(summary)
    return { ...browserDetails(name, browser.version()), samples, summary }
  } finally {
    await browser.close()
  }
}

if (import.meta.main) {
  const { values: options } = parseArgs({
    options: {
      snapshot: { type: 'string' },
      baseline: { type: 'string' },
      source: { type: 'string' },
      browser: { type: 'string', default: 'chromium,firefox,webkit' },
      'tree-only': { type: 'boolean', default: false },
      trials: { type: 'string', default: '16' },
    },
  })
  assert(
    Boolean(options.snapshot) !== Boolean(options.baseline),
    'Choose --snapshot=path.json or --baseline=path.json',
  )
  if (options.snapshot) {
    print(options.snapshot, await snapshot(options.source ?? '.'))
  } else {
    assert(!options.source, '--source is only valid with --snapshot')
    const trials = Number(options.trials)
    assert(
      Number.isInteger(trials) && trials >= 12 && trials <= 200 && trials % 2 === 0,
      'Expected an even trial count from 12 to 200',
    )
    const system = options.browser === 'chrome'
    const names = options.browser.split(',')
    assert(
      system ||
        (names.every((k) => Object.hasOwn(engines, k)) && new Set(names).size === names.length),
      'Invalid browser list',
    )
    const baseline = JSON.parse(read(options.baseline))
    const current = await snapshot('.')
    assert.equal(
      current.digest,
      baseline.digest,
      'Benchmark fixtures changed. Recreate the baseline with matching fixtures.',
    )
    for (const key of Object.keys(current.scripts))
      assert.equal(hash(baseline.scripts[key]), baseline.hashes[key], 'Invalid baseline bundle')
    const scenes = options['tree-only'] ? ['tree'] : allScenes
    const browsers = {}
    for (const name of names) {
      const result = await measure(name, { baseline, current }, trials, scenes)
      browsers[name] = result
      if (Object.values(result.summary).some((x) => x.regression)) process.exitCode = 1
    }
    const output = `test-results/performance${system ? '-chrome' : ''}${options['tree-only'] ? '-tree' : ''}.json`
    print(output, {
      trials,
      relative,
      absoluteMs,
      alpha,
      units: 'ms',
      digest: current.digest,
      baseline: baseline.hashes,
      current: current.hashes,
      browsers,
    })
    console.log('Saved ' + output)
  }
}
