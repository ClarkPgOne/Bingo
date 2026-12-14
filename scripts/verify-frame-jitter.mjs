// Recompute every published statistic from the raw frame intervals, without a browser.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const quick = process.argv.includes('--quick')
const folder = quick ? 'test-results' : 'benchmarks/results'
const file = new URL('../' + folder + '/frame-jitter.json', import.meta.url)
const { meta, samples, summary } = JSON.parse(readFileSync(file, 'utf8'))
const ids = ['native', 'before', 'bingo', 'react', 'vue', 'solid'].sort()
const complete = (keys) => assert.deepEqual([...keys].sort(), ids)

assert.equal(meta.quick, quick)
assert.equal(meta.browser, 'Firefox')
assert.equal(meta.scene, 'tree')
assert.ok(meta.version && Number.isFinite(Date.parse(meta.date)))
assert.match(meta.baseline, /^[a-f\d]{7,40}$/)
assert.deepEqual(meta.viewport, { width: 1280, height: 800 })
assert.equal(meta.rounds, quick ? 1 : 6)
assert.equal(meta.orders.length, meta.rounds)
assert.equal(samples.length, meta.rounds)
assert.equal(meta.frameWork, 128)
assert.equal(meta.frameWarmups, 8)
assert.equal(meta.idleWarmups, 5)
assert.equal(meta.frameCount, quick ? 12 : 90)
assert.equal(meta.idleCount, quick ? 8 : 24)
assert.deepEqual(meta.preparation, {
  verifySteps: 24,
  warmups: quick ? 1 : 3,
  rounds: quick ? 3 : 9,
  steps: quick ? 96 : 4096,
  layouts: quick ? 12 : 160,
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
  'Firefox tree rounds and',
  intervals,
  'loaded frame intervals',
)
