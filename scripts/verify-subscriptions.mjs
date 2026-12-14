import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const retained = JSON.parse(
  readFileSync(new URL('../benchmarks/results/subscriptions.json', import.meta.url), 'utf8'),
)
assert.equal(retained.meta.rows, 10000)
assert.equal(retained.meta.rounds, 6)
for (const key of ['pair', 'membership', 'three', 'deep']) {
  const { samples, medianBytes } = retained.workloads[key]
  for (const id of ['before', 'bingo']) {
    const values = [...samples[id]].sort((a, b) => a - b)
    assert.equal(values.length, retained.meta.rounds)
    assert.ok(values.every((n) => Number.isFinite(n)))
    assert.equal(medianBytes[id], (values[2] + values[3]) / 2)
  }
}
console.log('Verified paired heap samples for four subscription patterns')
