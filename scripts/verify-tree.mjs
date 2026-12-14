import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const { meta, browsers } = JSON.parse(
  readFileSync(new URL('../benchmarks/results/tree.json', import.meta.url), 'utf8'),
)
assert.equal(meta.rounds, 30)
assert.equal(meta.orders.length, 6)
assert.equal(new Set(meta.orders.map((row) => row.join(','))).size, 6)
const ids = ['before', 'bingo', 'native']
for (const order of meta.orders) assert.deepEqual([...order].sort(), ids)
assert.equal(new Set(Object.values(meta.bundles)).size, 3)
for (const engine of ['chrome', 'firefox', 'webkit']) {
  const { samples, medianMs, ratio } = browsers[engine]
  assert.equal(samples.length, meta.rounds)
  samples.forEach((trial, i) => assert.deepEqual(Object.keys(trial), meta.orders[i % 6]))
  for (const id of ids) {
    const values = samples.map((t) => t[id]).sort((a, b) => a - b)
    assert.ok(values.every((t) => Number.isFinite(t) && t >= 0))
    assert.equal(medianMs[id], (values[14] + values[15]) / 2)
  }
  assert.ok(medianMs.native > 0)
  assert.equal(ratio, medianMs.bingo / medianMs.native)
}
console.log('Verified mount medians, ratios and trial orders for 270 fresh documents')
