import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { legacyImports } from './bench-imports.mjs'
import { browserDetails, launchPinned } from './pinned-browsers.mjs'
import { performanceReport } from './performance-report.mjs'
import { batchSizes, collectPairs, compare, snapshot, summarize } from './performance.mjs'

const pairs = (baseline, current, n = 16) =>
  Array.from({ length: n }, () => ({ baseline, current }))

test('detects a persistent slowdown and uses the exact upper tail', () => {
  const result = compare([...pairs(1, 1.25, 14), ...pairs(1, 1, 2)])
  assert.equal(result.regression, true)
  assert.equal(result.ratio, 1.25)
  assert.equal(result.hits, 14)
  assert.equal(result.p, (120 + 16 + 1) / 65536)
})

test('requires both an absolute and a relative increase', () => {
  assert.equal(compare(pairs(2, 2.2)).regression, false)
  assert.equal(compare(pairs(0.01, 0.029)).regression, false)
  assert.equal(compare(pairs(0.2, 0.23)).regression, true)
  assert.equal(compare(pairs(2, 1)).regression, false)
})

test('keeps tied clock readings and ignores sporadic slow samples', () => {
  const result = compare([...pairs(1, 2, 13), ...pairs(1, 1, 3)])
  assert.equal(result.regression, false)
  assert.equal(result.hits, 13)
  assert.equal(compare([...pairs(1, 1, 15), ...pairs(0, 100, 1)]).regression, false)
})

test('compares matching pairs rather than separately ordered samples', () => {
  const samples = pairs(1, 1.5, 8).concat(pairs(2, 3, 8))
  assert.equal(compare(samples).regression, true)
  const reversed = samples.map(({ baseline }, i) => ({
    baseline,
    current: samples.at(-1 - i).current,
  }))
  assert.equal(compare(reversed).regression, false)
})

test('rejects missing, invalid and inadequate measurements', () => {
  for (const bad of [NaN, Infinity, undefined, -1, 0]) assert.throws(() => compare(pairs(1, bad)))
  for (const n of [0, 8, 15, 202]) assert.throws(() => compare(pairs(1, 1, n)))
})

test('requires more than one clock tick when time is quantized', () => {
  assert.equal(compare(pairs(1, 2.000000000000001), 1).regression, false)
  assert.equal(compare(pairs(6 / 24, 7 / 24), 1 / 24).regression, false)
  assert.equal(compare(pairs(6 / 24, 8 / 24), 1 / 24).regression, true)
})

test('distinguishes the WebKit swap median gap from the median paired change', () => {
  // CI #26 recorded these whole-millisecond batch totals for 41 swaps each.
  const baseline = [18, 17, 26, 32, 18, 28, 17, 27, 18, 17, 17, 28, 18, 27, 17, 17]
  const current = [27, 17, 17, 25, 18, 17, 22, 17, 28, 29, 18, 17, 21, 17, 26, 28]
  const samples = baseline.map((value, i) =>
    Object.freeze({ baseline: value, current: current[i] }),
  )
  const result = compare(Object.freeze(samples), 1)
  assert.equal(result.baseline, 18)
  assert.equal(result.current, 19.5)
  assert.equal(result.medianDeltaMs, 0.5)
  assert.equal(result.baselineMean, 21.375)
  assert.equal(result.currentMean, 21.5)
  assert.equal(result.meanDeltaMs, 0.125)
  assert.equal(result.meanRatio, 21.5 / 21.375)
  assert.deepEqual([result.faster, result.tied, result.slower], [6, 2, 8])
  assert.equal(result.mixed, false)
  assert.equal(result.regression, false)
})

test('marks disagreement without letting an outlier decide the regression gate', () => {
  const noisy = compare([...pairs(1, 1, 15), ...pairs(0, 100, 1)])
  assert.equal(noisy.medianDeltaMs, 0)
  assert.equal(noisy.meanDeltaMs, 6.25)
  assert.equal(noisy.mixed, true)
  assert.equal(noisy.regression, false)

  const persistent = compare([...pairs(1, 1.5, 15), ...pairs(100, 0, 1)])
  assert.equal(persistent.medianDeltaMs, 0.5)
  assert.ok(persistent.meanDeltaMs < 0)
  assert.equal(persistent.mixed, true)
  assert.equal(persistent.regression, true)
})

test('treats rounding noise as a tie and rejects invalid clock floors', () => {
  const result = compare([...pairs(1, 1 + 1e-10, 8), ...pairs(1, 1 - 1e-10, 8)])
  assert.equal(result.tied, 16)
  for (const tick of [-1, Infinity, NaN]) assert.throws(() => compare(pairs(1, 1), tick))
})

test('runs fresh comparison and control measurements in balanced orders', async () => {
  assert.deepEqual(batchSizes, {
    tree: 1,
    'equal-numeric': 120,
    'equal-string': 120,
    'append-numeric': 120,
    'append-string': 120,
    swap: 205,
  })
  const scenes = Object.keys(batchSizes)
  const calls = []
  const { samples, controlSamples, schedule } = await collectPairs(scenes, 12, async (step) => {
    calls.push(step)
    return calls.length // A unique time per call catches reuse of either slot.
  })
  assert.equal(calls.length, 12 * scenes.length * 4)
  assert.equal(schedule.length, 12)
  assert.deepEqual(new Set(schedule.map((s) => s.firstScene)), new Set(scenes))
  for (let i = 0; i < schedule.length; i += 4) {
    const orders = schedule.slice(i, i + 4).map((s) => [s.firstPair, s.firstSlot].join(' '))
    assert.deepEqual(orders.sort(), [
      'comparison baseline',
      'comparison current',
      'control baseline',
      'control current',
    ])
  }
  for (const [index, { scene, trial, control, slot, source, rounds }] of calls.entries()) {
    const plan = schedule[trial]
    assert.equal(plan.firstSlot, trial % 2 ? 'current' : 'baseline')
    if (index % (4 * scenes.length) === 0) assert.equal(scene, plan.firstScene)
    const firstPair = index % 4 < 2
    assert.equal(control, firstPair === (plan.firstPair === 'control'))
    assert.equal(slot === plan.firstSlot, index % 2 === 0)
    assert.equal(source, control ? 'baseline' : slot)
    assert.equal(rounds, batchSizes[scene])
    const group = control ? controlSamples : samples
    assert.equal(group[scene][trial][slot], index + 1)
  }
})

test('accounts for clock granularity in both the comparison and the control', () => {
  const samples = { tree: pairs(2, 3), swap: pairs(0.2, 0.23), 'equal-string': pairs(0.2, 0.23) }
  const { summary, control } = summarize(samples, structuredClone(samples), 'webkit')
  assert.equal(summary.tree.minDeltaMs, 1)
  assert.equal(summary.tree.regression, false)
  assert.equal(control.summary.tree.drift, false)
  for (const scene of ['swap', 'equal-string']) {
    assert.equal(summary[scene].minDeltaMs, 0.02)
    assert.equal(summary[scene].regression, true)
    assert.equal(control.summary[scene].drift, true)
  }
  assert.equal(summarize(samples, samples, 'chromium').summary.tree.regression, true)
  assert.throws(() => summarize(samples, { tree: pairs(2, 2) }, 'webkit'))
})

test('flags mean-only and paired-only control drift in either direction independently', () => {
  // Adjacent samples differ by 1 even though the two distributions are identical.
  const shifted = Array.from({ length: 16 }, (_, i) => ({
    baseline: i + 1,
    current: ((i + 1) % 16) + 1,
  }))
  for (const rows of [shifted, [...pairs(1, 1, 15), ...pairs(1, 9, 1)]]) {
    const reversed = rows.map(({ baseline, current }) => ({ baseline: current, current: baseline }))
    for (const swap of [rows, reversed]) {
      const { summary, control } = summarize({ swap: pairs(1, 1) }, { swap }, 'firefox')
      assert.equal(compare(swap).mixed, true)
      assert.equal(control.source, 'baseline')
      assert.deepEqual(control.samples.swap, swap)
      assert.equal(control.summary.swap.drift, true)
      assert.equal(summary.swap.regression, false)
    }
  }
})

test('shows control warnings without hiding regressions and separates same-bundle results', () => {
  const comparison = { swap: pairs(1, 1.25), tree: pairs(2, 2 - 1e-12) }
  const controls = { swap: pairs(1, 2), tree: pairs(3, 3) }
  const result = summarize(comparison, controls, 'chromium')
  assert.equal(result.summary.swap.regression, true)
  assert.equal(result.control.summary.swap.drift, true)
  assert.equal(result.control.summary.tree.drift, false)
  const report = performanceReport({
    trials: 16,
    batchSizes,
    baseline: { swap: 'old', tree: 'shared' },
    current: { swap: 'new', tree: 'shared' },
    browsers: { chromium: { version: '140', ...result } },
  })
  assert.match(report, /swap \| 205 .*\+25\.0%.*0\.2500.*16\/16 \| Regression · Control drift \|/)
  assert.match(report, /tree \| 1 .*Pass · Identical JS/)
  assert.match(report, /A\/A controls/)
  assert.doesNotMatch(report, /-0\.0000|[+-]0\.0%|undefined|NaN/)
})

test('keeps a focused run balanced with a final two-trial block', async () => {
  const { schedule, samples, controlSamples } = await collectPairs(['tree'], 14, () => 1)
  assert.equal(samples.tree.length, 14)
  assert.equal(controlSamples.tree.length, 14)
  assert.ok(schedule.every((s) => s.firstScene === 'tree'))
  assert.equal(schedule.filter((s) => s.firstPair === 'control').length, 7)
  assert.equal(schedule.filter((s) => s.firstSlot === 'current').length, 7)
  await assert.rejects(
    collectPairs(['swap'], 13, () => 1),
    /paired trials/,
  )
})

test('adapts package imports for pre-rename builds without changing the measured data', () => {
  const view = `import { mount } from 'bingox'
import { reactive } from "@bingox/store"
import { compile } from '@bingox/compiler'
const label = 'from "bingox"'`
  const legacy = `import { mount } from '@bingo/core'
import { reactive } from "@bingo/store"
import { compile } from '@bingo/compiler'
const label = 'from "bingox"'`
  assert.equal(legacyImports(view), legacy)
  assert.equal(legacyImports(legacy), legacy)
})

// A Playwright update must include deliberate review of the browser matrix.
test('records the pinned headless executables and their build revisions', () => {
  for (const [name, version, executable, revision] of [
    ['chromium', '140.0.7339.186', 'chromium-headless-shell', '1193'],
    ['chromium-full', '140.0.7339.186', 'chromium', '1193'],
    ['firefox', '141.0', 'firefox', '1490'],
    ['webkit', '26.0', 'webkit', '2203'],
  ]) {
    const details = browserDetails(name, version)
    assert.equal(details.playwright, '1.55.1')
    assert.equal(details.executable, executable)
    assert.equal(details.mode, 'pinned')
    assert.equal(details.revision, revision)
    assert.equal(details.platform, process.platform)
    assert.equal(details.arch, process.arch)
    assert.ok(details.osRelease)
    assert.throws(() => browserDetails(name, version + '.1'), /Unexpected/)
  }
  const diagnostic = browserDetails('chrome', '159.0.0.0')
  assert.equal(diagnostic.mode, 'system')
  assert.equal(diagnostic.revision, null)
})

test('closes a mismatched binary and never retries with a system channel', async () => {
  let closed = false
  const launches = []
  const engine = {
    name: () => 'chromium',
    launch: async (options) => {
      launches.push(options)
      return {
        version: () => '159.0.0.0',
        close: async () => {
          closed = true
        },
      }
    },
  }
  await assert.rejects(launchPinned(engine), /Unexpected chromium-headless-shell version/)
  assert.equal(closed, true)
  assert.deepEqual(launches, [{ headless: true }])
})

test('uses the same benchmark module name under a src checkout and Windows directories', async () => {
  const { fixtureName } = await import('./bench-browser.mjs')
  const { compile } = await import('@bingox/compiler')
  const input = 'function Field(){let text="";return <input bind:value={text}/>}'
  const expected = 'benchmarks/complex/bingo.jsx'
  const output = compile(input, { filename: expected }).code
  for (const root of [
    '/build/src/.bingox-perf-0001',
    '/tmp/.bingox-perf-0002',
    'C:\\dir\\src\\.bingox-perf-0003',
  ]) {
    const filename = fixtureName(root + '/benchmarks/complex/bingo.jsx')
    assert.equal(filename, expected)
    assert.equal(compile(input, { filename }).code, output)
  }
})

test('all production benchmark bundles are independent of a temporary src parent', async () => {
  const dir = mkdtempSync('.bingox-path-test-')
  try {
    const src = join(dir, 'src')
    mkdirSync(src)
    const left = await snapshot('.', dir)
    const right = await snapshot('.', src)
    assert.deepEqual(left.hashes, right.hashes)
    assert.deepEqual(Object.keys(left.hashes).sort(), ['append', 'equal', 'swap', 'tree'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
