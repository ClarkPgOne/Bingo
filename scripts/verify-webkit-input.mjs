import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const { meta, samples, summary } = JSON.parse(
  readFileSync('benchmarks/results/webkit-input-order.json', 'utf8'),
)
assert.equal(meta.fields, 1000)
assert.equal(meta.steps, 3000)
assert.equal(meta.warmups, 3)
assert.equal(meta.orders.length, 24)
assert.ok(meta.version)
assert.match(meta.baseline, /^[a-f\d]{7,40}$/)
assert.notEqual(meta.bundles.before, meta.bundles.bingo)
const median = (values) => {
  assert.equal(values.length, 12)
  values.sort((a, b) => a - b)
  return (values[5] + values[6]) / 2
}
for (const id of ['before', 'bingo']) {
  assert.match(meta.bundles[id], /^[a-f\d]{64}$/)
  const times = samples[id].inputUs
  assert.equal(times.length, 24)
  assert.ok(times.every((t) => Number.isFinite(t) && t > 0))
  const pairs = []
  for (let i = 0; i < 24; i += 2) {
    assert.deepEqual([...meta.orders[i]].sort(), ['before', 'bingo'])
    assert.deepEqual(meta.orders[i], meta.orders[i + 1])
    pairs.push((times[i] + times[i + 1]) / 2)
  }
  for (const phase of [0, 1]) {
    assert.equal(meta.orders.filter((o, i) => i % 2 === phase && o[0] === id).length, 6)
    assert.equal(
      summary[id][phase ? 'fillFirst' : 'clearFirst'],
      median(times.filter((_, i) => i % 2 === phase)),
    )
  }
  assert.equal(summary[id].balanced, median(pairs))
}
console.log('Verified 144,000 WebKit input events across both phases and build orders')
