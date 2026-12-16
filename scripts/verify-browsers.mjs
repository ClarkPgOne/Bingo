import { readFileSync, writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'

const archived = process.argv.includes('--v1.1')
  ? 'v1.1.0'
  : process.argv.includes('--v1')
    ? 'v1.0.0'
    : undefined
const runtime = !archived && process.argv.includes('--runtime')
const current = !!archived || runtime || process.argv.includes('--current')
const folder = archived
  ? 'benchmarks/results/' + archived + '/'
  : current
    ? 'test-results/browsers/'
    : 'benchmarks/results/'
const load = (name) => JSON.parse(readFileSync(folder + name + '.json', 'utf8'))
const { meta, browsers } = load('browsers')
const { meta: collected, raw } = load('browsers-samples')
assert.deepEqual(meta, collected, 'mixed snapshots')
assert.match(meta.fingerprint, /^[a-f0-9]{64}$/)
for (const count of [
  meta.rounds,
  meta.coldRounds,
  meta.memoryRounds,
  meta.frameCount,
  meta.idleCount,
])
  assert.ok(Number.isInteger(count) && count > 0, 'invalid sample count')
const ids = runtime
  ? ['native', 'bingo']
  : current
    ? ['native', 'bingo', 'react', 'vue', 'solid']
    : ['native', 'before', 'bingo', 'react', 'vue', 'solid']
if (current) {
  // Reject abbreviated smoke runs. They write into the same scratch directory.
  assert.ok(
    meta.rounds >= 9 && meta.coldRounds >= 11 && meta.frameCount >= 90 && meta.memoryRounds >= 3,
    runtime
      ? 'Run npm run bench:runtime for full samples'
      : 'Run npm run bench:current for full samples',
  )
}
const sum = (xs) => xs.reduce((s, x) => s + x, 0)
const sorted = (xs) => [...xs].sort((a, b) => a - b)
const median = (xs) => {
  const values = sorted(xs)
  return (values[Math.floor((values.length - 1) / 2)] + values[Math.floor(values.length / 2)]) / 2
}
const close = (x, y) =>
  assert.ok(Number.isFinite(x) && Math.abs(x - y) < 0.00000051, x + ' != ' + y)
const nonnegative = (xs) => assert.ok(xs.every((x) => Number.isFinite(x) && x >= 0))
let groups = 0,
  intervals = 0
for (const engine of ['chrome', 'firefox', 'webkit']) {
  const report = browsers[engine],
    samples = raw[engine]
  assert.equal(report.name, samples.name)
  assert.equal(report.version, samples.version)
  for (const id of current ? ['bingo'] : ['before', 'bingo']) {
    const trials = samples.proxy[id]
    assert.equal(trials.length, meta.rounds)
    for (const key of ['wrap', 'subscribe', 'total']) {
      const data = trials.map((row) => row[key])
      nonnegative(data)
      close(report.proxy[id][key], median(data))
    }
    for (const t of trials) close(t.total, t.wrap + t.subscribe)
  }
  for (const scene of ['tree', 'deep', 'form']) {
    for (const set of [report, samples]) {
      assert.deepEqual(
        Object.keys(set.scenes[scene]).sort(),
        [...ids].sort(),
        'unexpected adapters',
      )
    }
    for (const id of ids) {
      const { cold, warm, rss, heap, frames } = samples.scenes[scene][id]
      const result = report.scenes[scene][id]
      assert.equal(cold.length, meta.coldRounds)
      assert.equal(warm.length, meta.rounds)
      for (const c of cold) assert.ok(c.coldLayout >= c.cold)
      for (const [trials, metrics] of [
        [cold, ['cold', 'coldLayout']],
        [warm, ['mount', 'update', 'layout', 'unmount']],
      ]) {
        const n = Math.floor(trials.length / 5)
        for (const metric of metrics) {
          const data = sorted(trials.map((row) => row[metric]))
          nonnegative(data)
          const middle = data.slice(n, data.length - n)
          const mean = sum(middle) / middle.length
          close(result[metric], mean || (trials === warm ? sum(data) / data.length : 0))
        }
      }
      assert.equal(heap.length, engine === 'chrome' ? meta.memoryRounds : 0)
      assert.equal(rss.length, meta.platform === 'darwin' ? meta.memoryRounds : 0)
      for (const m of heap) {
        nonnegative([m.mounted, m.base])
        assert.equal(m.delta, m.mounted - m.base)
      }
      for (const m of rss) {
        assert.equal(m.base.length, 3)
        assert.equal(m.mounted.length, 3)
        nonnegative([...m.mounted, ...m.base])
        assert.equal(m.delta, median(m.mounted) - median(m.base))
      }
      for (const [key, trials] of [
        ['rss', rss],
        ['heap', heap],
      ])
        assert.equal(result[key], trials.length ? median(trials.map((t) => t.delta)) : null)
      const { times, idle, workTimes } = frames
      assert.equal(times.length, meta.frameCount)
      assert.equal(idle.length, meta.idleCount)
      assert.equal(workTimes.length, meta.frameCount)
      nonnegative([...times, ...idle, ...workTimes])
      assert.ok(
        workTimes.every((time, i) => time <= times[i]),
        'work exceeds its frame interval',
      )
      close(result.idle, (1000 * idle.length) / sum(idle))
      close(result.fps, (1000 * times.length) / sum(times))
      close(result.work, median(workTimes))
      close(result.frameP95, sorted(times)[Math.ceil(0.95 * times.length) - 1])
      close(
        result.slow,
        (100 * times.filter((time) => time > 1.5 * median(idle)).length) / times.length,
      )
      groups++
      intervals += times.length
    }
  }
}
console.log(
  groups + ' browser/scene/adapter combinations and ' + intervals + ' frame intervals verified',
)

if (current) {
  const { browserReport } = await import('./browser-report.mjs')
  // Keep the public name used when each archived report was generated.
  const report = browserReport(meta, browsers, ids, archived ? 'Bingo' : 'BingoX')
  if (archived) assert.equal(readFileSync(folder + 'report.md', 'utf8'), report)
  else {
    writeFileSync(folder + 'report.md', report)
    console.log('Wrote ' + folder + 'report.md')
  }
}
