// Recompute every published statistic from the raw frame intervals, without a browser.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'

const formArg = process.argv.slice(2).find((arg) => arg.startsWith('--form'))
if (formArg && !['--form=firefox', '--form=webkit'].includes(formArg))
  throw Error('Expected --form=firefox or --form=webkit')
const form = !!formArg
const engine = formArg === '--form=webkit' ? 'WebKit' : 'Firefox'
const output = form ? 'form-frames-' + engine.toLowerCase() : 'frame-jitter'
const quick = process.argv.includes('--quick')
const local = !quick && (form || process.argv.includes('--local'))
const folder = quick ? 'test-results' : local ? 'test-results/browsers' : 'benchmarks/results'
const file = new URL('../' + folder + '/' + output + '.json', import.meta.url)
const { meta, samples, summary } = JSON.parse(readFileSync(file, 'utf8'))
const ids = ['native', 'before', 'bingo', 'react', 'vue', 'solid'].sort()
const complete = (keys) => assert.deepEqual([...keys].sort(), ids)

assert.equal(meta.quick, quick)
assert.equal(meta.browser, engine)
assert.equal(meta.scene, form ? 'form' : 'tree')
assert.ok(meta.version && Number.isFinite(Date.parse(meta.date)))
assert.match(meta.baseline, /^[a-f\d]{7,40}$/)
assert.deepEqual(meta.viewport, { width: 1280, height: 800 })
assert.equal(meta.rounds, quick ? 1 : 6)
assert.equal(meta.orders.length, meta.rounds)
assert.equal(samples.length, meta.rounds)
assert.equal(meta.frameWork, form ? 12 : 128)
assert.equal(meta.frameWarmups, 8)
assert.equal(meta.idleWarmups, 5)
assert.equal(meta.frameCount, quick ? 12 : 90)
assert.equal(meta.idleCount, quick ? 8 : 24)
assert.deepEqual(meta.preparation, {
  verifySteps: 24,
  warmups: quick ? 1 : 3,
  rounds: quick ? 3 : 9,
  steps: form ? (quick ? 32 : 320) : quick ? 96 : 4096,
  layouts: form ? (quick ? 6 : 24) : quick ? 12 : 160,
})
complete(Object.keys(meta.bundles))
complete(Object.keys(summary))
assert.equal(new Set(Object.values(meta.bundles)).size, ids.length)
for (const hash of Object.values(meta.bundles)) assert.match(hash, /^[a-f\d]{64}$/)

const neighbors = new Set()
for (const [i, order] of meta.orders.entries()) {
  complete(order)
  assert.deepEqual(Object.keys(samples[i]), order, 'Sample order differs from execution order')
  for (let j = 1; j < order.length; j++) neighbors.add(order[j - 1] + '/' + order[j])
}
if (!quick) {
  for (let j = 0; j < ids.length; j++) complete(meta.orders.map((row) => row[j]))
  assert.equal(neighbors.size, ids.length * (ids.length - 1), 'Unbalanced adjacent pairs')
}

const sorted = (xs) => [...xs].sort((a, b) => a - b)
const median = (xs) => {
  const s = sorted(xs)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}
const average = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
function compare(actual, expected) {
  for (const [name, n] of Object.entries(expected)) {
    assert.ok(
      Number.isFinite(actual[name]) && Math.abs(actual[name] - n) < 1e-9,
      name + ': ' + actual[name] + ' differs from ' + n,
    )
  }
}
let intervals = 0
for (const id of ids) {
  const trials = []
  for (const round of samples) {
    const { times, idle, workTimes, stats } = round[id]
    assert.equal(times.length, meta.frameCount)
    assert.equal(idle.length, meta.idleCount)
    assert.equal(workTimes.length, times.length)
    for (const xs of [times, idle, workTimes])
      assert.ok(xs.every((t) => Number.isFinite(t) && t >= 0))
    assert.ok(median(idle) > 0 && average(times) > 0)
    assert.ok(
      workTimes.every((work, i) => work <= times[i]),
      'Work exceeds frame interval',
    )
    const threshold = 1.5 * median(idle)
    const row = {
      idleFps: 1000 / average(idle),
      fps: 1000 / average(times),
      p95Ms: sorted(times)[Math.ceil((95 * times.length) / 100) - 1],
      medianWorkMs: median(workTimes),
      longestMs: Math.max(...times),
      slowCount: times.reduce((count, t) => count + Number(t > threshold), 0),
    }
    compare(stats, row)
    trials.push(row)
    intervals += times.length
  }
  const rates = trials.map((t) => t.fps)
  const p95 = trials.map((t) => t.p95Ms)
  const slowCount = trials.reduce((sum, t) => sum + t.slowCount, 0)
  compare(summary[id], {
    medianIdleFps: median(trials.map((t) => t.idleFps)),
    medianFps: median(rates),
    worstFps: sorted(rates)[0],
    medianP95Ms: median(p95),
    worstP95Ms: sorted(p95).at(-1),
    medianWorkMs: median(trials.map((t) => t.medianWorkMs)),
    longestMs: Math.max(...trials.map((t) => t.longestMs)),
    slowCount,
    slowPct: (100 * slowCount) / (meta.rounds * meta.frameCount),
    roundsWithSlowFrames: trials.filter((t) => t.slowCount !== 0).length,
  })
}
console.log(
  'Verified',
  samples.length,
  engine,
  meta.scene,
  'rounds and',
  intervals,
  'loaded frame intervals',
)

if (local) {
  const labels = {
    native: 'Native JS',
    bingo: '**BingoX**',
    before: 'Bingo ' + meta.baseline,
    react: 'React',
    vue: 'Vue',
    solid: 'Solid',
  }
  const report = [
    '# ' + engine + (form ? ' large form' : '') + ' frame repeatability',
    '',
    meta.date + ' · ' + engine + ' ' + meta.version + ' · ' + meta.cpu,
    '',
    'Each implementation ran once in every position. Each trial updated ' +
      meta.frameWork +
      (form
        ? ' fields per frame with validation in a 1,000-field form over '
        : ' leaves per frame over ') +
      meta.frameCount +
      ' loaded intervals. FPS measures foreground animation callbacks in the automated browser.',
    '',
    '| Implementation | Median idle FPS | Median FPS | Worst FPS | Median P95 ms | Longest ms | Slow intervals |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  ]
  for (const [id, name] of Object.entries(labels)) {
    const s = summary[id]
    report.push(
      '| ' +
        [
          name,
          s.medianIdleFps.toFixed(1),
          s.medianFps.toFixed(1),
          s.worstFps.toFixed(1),
          s.medianP95Ms.toFixed(2),
          s.longestMs.toFixed(2),
          s.slowCount + ' / ' + meta.rounds * meta.frameCount,
        ].join(' | ') +
        ' |',
    )
  }
  report.push(
    '',
    'A slow interval exceeds 1.5× the median idle interval of its own trial. The P95 column uses the median of the trial percentiles. See the [raw intervals, trial orders and build hashes](' +
      output +
      '.json).',
    '',
  )
  writeFileSync(new URL(output + '.md', file), report.join('\n'))
}
