import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const quick = process.argv.includes('--quick')
const folder = quick ? 'test-results' : 'benchmarks/results'
const { meta, browsers } = JSON.parse(readFileSync(folder + '/branches.json', 'utf8'))
const ids = ['before', 'bingo', 'native', 'react', 'solid', 'vue']
assert.equal(meta.quick, quick)
assert.equal(meta.initialLeaves, 1024)
assert.equal(meta.branches, 64)
assert.equal(meta.steps, quick ? 67 : 256)
assert.equal(meta.warmupSteps, quick ? 8 : 128)
assert.equal(meta.rounds, quick ? 1 : 6)
assert.equal(meta.orders.length, meta.rounds)
assert.match(meta.baseline, /^[a-f\d]{7,40}$/)
for (const id of ids) assert.match(meta.bundles[id], /^[a-f\d]{64}$/)
assert.equal(new Set(Object.values(meta.bundles)).size, 6)
const pairs = new Set()
for (const order of meta.orders) {
  assert.deepEqual([...order].sort(), ids)
  for (let i = 1; i < order.length; i++) pairs.add(order[i - 1] + '/' + order[i])
}
if (!quick) {
  assert.equal(pairs.size, 30)
  for (let i = 0; i < 6; i++) assert.deepEqual(meta.orders.map((o) => o[i]).sort(), ids)
}
for (const key of ['chrome', 'firefox', 'webkit']) {
  const { version, samples, medianUs } = browsers[key]
  assert.ok(version)
  assert.equal(samples.length, meta.rounds)
  samples.forEach((s, i) => assert.deepEqual(Object.keys(s), meta.orders[i]))
  for (const id of ids) {
    const times = samples.map((s) => s[id]).sort((a, b) => a - b)
    assert.ok(times.every((t) => Number.isFinite(t) && t >= 0))
    assert.equal(medianUs[id], quick ? times[0] : (times[2] + times[3]) / 2)
  }
}
console.log(
  'Verified ' +
    meta.rounds * ids.length * 3 * meta.steps +
    ' timed branch replacements and all trial medians',
)
