import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium, firefox, webkit } from 'playwright'
import { browserDetails, launchPinned } from './pinned-browsers.mjs'
import { performanceReport } from './performance-report.mjs'
import { legacyImports } from './bench-imports.mjs'

const engines = { chromium, firefox, webkit }
const editsPerBatch = 120
export const batchSizes = Object.freeze({
  tree: 1,
  'equal-numeric': editsPerBatch,
  'equal-string': editsPerBatch,
  'append-numeric': editsPerBatch,
  'append-string': editsPerBatch,
  swap: 205,
})
const allScenes = Object.keys(batchSizes)
const hash = (text) => createHash('sha256').update(text).digest('hex')
const read = (file) => readFileSync(file, 'utf8')
const print = (path, data) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
}

const relative = 0.1
const absoluteMs = 0.02
const alpha = 0.0025 // Conservative family threshold for six workloads on three engines.

const epsilon = 1e-9

function validateTrials(n) {
  assert(
    Number.isInteger(n) && n >= 12 && n <= 200 && n % 2 === 0,
    'Use 12 to 200 paired trials, in both orders',
  )
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length / 2
  return (sorted[mid - 1] + sorted[mid]) / 2
}

function mean(values) {
  return values.reduce((sum, value) => sum + value, 0) / values.length
}

function describe(samples, tickMs) {
  validateTrials(samples.length)
  assert(Number.isFinite(tickMs) && tickMs >= 0, 'Invalid clock resolution')
  const left = samples.map(({ baseline }) => baseline)
  const right = samples.map(({ current }) => current)
  const valid = (x) => Number.isFinite(x) && x >= 0
  assert(left.every(valid) && right.every(valid), 'Invalid sample')
  const baseline = median(left)
  const current = median(right)
  assert(baseline > 0 && current > 0, 'Median below clock resolution')
  const baselineMean = mean(left)
  const currentMean = mean(right)
  // Keep pairs intact. The difference of the two medians can differ from this median.
  const deltas = samples.map(({ baseline, current }) => current - baseline)
  const faster = deltas.filter((d) => d < -epsilon).length
  const slower = deltas.filter((d) => d > epsilon).length
  return {
    baseline,
    current,
    ratio: current / baseline,
    baselineMean,
    currentMean,
    meanRatio: currentMean / baselineMean,
    medianDeltaMs: median(deltas),
    meanDeltaMs: mean(deltas),
    faster,
    tied: samples.length - faster - slower,
    slower,
    minDeltaMs: Math.max(absoluteMs, tickMs),
  }
}

// Each diagnostic compares the observed shift against both review margins.
// The two copies in an A/A test are interchangeable, including the denominator.
function directions(stats, control = false) {
  const { baseline, current, baselineMean, currentMean, medianDeltaMs, minDeltaMs } = stats
  function direction(delta, reference) {
    return Math.abs(delta) > Math.max(minDeltaMs, reference * relative) + epsilon
      ? Math.sign(delta)
      : 0
  }
  const center = control ? Math.min(baseline, current) : baseline
  return [
    direction(current - baseline, center),
    direction(medianDeltaMs, center),
    direction(
      currentMean - baselineMean,
      control ? Math.min(baselineMean, currentMean) : baselineMean,
    ),
  ]
}

export function compare(samples, tickMs = 0) {
  const stats = describe(samples, tickMs)
  const n = samples.length
  const slower = (a, b) => b > a + Math.max(stats.minDeltaMs, a * relative) + epsilon
  const hits = samples.filter((s) => slower(s.baseline, s.current)).length
  // Exact upper tail under a 50/50 null. Zero and tied pairs remain in the denominator.
  let mass = 2 ** -n
  let p = 0
  for (let k = 0; k <= n; k++) {
    if (k >= hits) p += mass
    mass *= (n - k) / (k + 1)
  }
  return {
    ...stats,
    mixed: new Set(directions(stats)).size > 1,
    hits,
    p: Math.min(p, 1),
    regression: slower(stats.baseline, stats.current) && p <= alpha,
  }
}

export function summarize(samples, controlSamples, browser) {
  const summary = {}
  const control = { source: 'baseline', samples: controlSamples, summary: {} }
  for (const [scene, pairs] of Object.entries(samples)) {
    assert.equal(controlSamples[scene]?.length, pairs.length, 'Missing control measurements')
    const tickMs = browser === 'webkit' ? 1 / batchSizes[scene] : 0
    summary[scene] = compare(pairs, tickMs)
    const stats = describe(controlSamples[scene], tickMs)
    control.summary[scene] = { ...stats, drift: directions(stats, true).some((d) => d !== 0) }
  }
  return { summary, control }
}

export async function snapshot(source, parent = source) {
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
  const temp = mkdtempSync(resolve(parent, '.bingox-perf-'))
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

// Every observation gets its own document. The control never borrows an A/B timing.
export async function collectPairs(scenes, trials, run) {
  validateTrials(trials)
  const groups = () => Object.fromEntries(scenes.map((scene) => [scene, []]))
  const samples = groups()
  const controlSamples = groups()
  const schedule = []
  for (let trial = 0; trial < trials; trial++) {
    const slots = trial % 2 ? ['current', 'baseline'] : ['baseline', 'current']
    // Cross the first slot with the first pair once per four trials.
    const controlFirst = trial % 4 === 1 || trial % 4 === 2
    const start = Math.floor(trial / 2) % scenes.length
    schedule.push({
      firstScene: scenes[start],
      firstPair: controlFirst ? 'control' : 'comparison',
      firstSlot: slots[0],
    })
    for (const scene of scenes.slice(start).concat(scenes.slice(0, start))) {
      for (const control of [controlFirst, !controlFirst]) {
        const pair = {}
        for (const slot of slots) {
          const source = control ? 'baseline' : slot
          pair[slot] = await run({ scene, trial, control, slot, source, rounds: batchSizes[scene] })
        }
        const group = control ? controlSamples : samples
        group[scene].push(pair)
      }
    }
  }
  return { samples, controlSamples, schedule }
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
    const { samples, controlSamples, schedule } = await collectPairs(
      scenes,
      trials,
      async ({ scene, trial, control, slot, source, rounds }) => {
        const [test, kind] = scene.split('-')
        const path = [scene, trial, control ? 'control' : 'comparison', slot].join('/')
        await page.goto('http://127.0.0.1/' + path, { waitUntil: 'domcontentloaded' })
        await page.addScriptTag({ content: builds[source].scripts[test] })
        await page.bringToFront()
        const elapsed = await page.evaluate(
          async ({ test, kind, engine, trial, rounds }) => {
            if (!self.crossOriginIsolated && engine !== 'webkit')
              throw Error('Expected cross-origin isolation')
            if (document.hidden) throw Error('Hidden document')
            if (test === 'tree') {
              const result = suite.cold('tree').cold
              await suite.verify('tree', 2)
              return result
            }
            if (test === 'swap') return suite.swap(rounds)
            const options = { kind, count: 10000, warmups: 8, rounds }
            const result = suite.run(options).commitPerUpdateMs
            // Validate the opposite final label once outside the timed sample.
            if (test === 'equal' && trial === 0) suite.run({ ...options, rounds: rounds + 1 })
            return result
          },
          { test, kind, engine, trial, rounds },
        )
        assert.deepEqual(errors, [])
        return elapsed
      },
    )
    const result = summarize(samples, controlSamples, engine)
    console.log(name, browser.version(), 'milliseconds per operation')
    console.table(
      Object.fromEntries(
        Object.entries(result.summary).map(([scene, s]) => [
          scene,
          {
            baseline: s.baseline,
            current: s.current,
            ratio: s.ratio,
            medianDeltaMs: s.medianDeltaMs,
            meanRatio: s.meanRatio,
            mixed: s.mixed,
            controlDrift: result.control.summary[scene].drift,
            hits: s.hits,
            p: s.p,
            regression: s.regression,
          },
        ]),
      ),
    )
    return { ...browserDetails(name, browser.version()), samples, schedule, ...result }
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
    validateTrials(trials)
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
    const report = {
      trials,
      relative,
      absoluteMs,
      alpha,
      units: 'ms',
      batchSizes: Object.fromEntries(scenes.map((scene) => [scene, batchSizes[scene]])),
      digest: current.digest,
      baseline: baseline.hashes,
      current: current.hashes,
      browsers,
    }
    const markdown = output.replace(/\.json$/, '.md')
    print(output, report)
    writeFileSync(markdown, performanceReport(report))
    console.log('Saved', output, 'and', markdown)
  }
}
