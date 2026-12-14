import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const { meta, browsers } = JSON.parse(readFileSync('benchmarks/results/setup.json', 'utf8'))
assert.equal(meta.count, 32768)
assert.equal(meta.passes, 16)
assert.equal(meta.rounds, 12)
assert.equal(meta.warmups, 4)
assert.match(meta.baseline, /^[a-f\d]{7,40}$/)
assert.notEqual(meta.bundles.before, meta.bundles.bingo)
for (const key of ['chrome', 'firefox', 'webkit']) {
  const browser = browsers[key]
  assert.ok(browser.version)
  for (const kind of ['component', 'subscription']) {
    for (const id of ['before', 'bingo']) {
      assert.match(meta.bundles[id], /^[a-f\d]{64}$/)
      const { samples, medianUs } = browser[kind]
      const times = [...samples[id]].sort((a, b) => a - b)
      assert.equal(times.length, meta.rounds)
      assert.ok(times.every((t) => Number.isFinite(t) && t >= 0))
      assert.ok(medianUs[id] > 0)
      assert.equal(medianUs[id], (times[5] + times[6]) / 2)
    }
  }
}
console.log('Verified component and subscription setup for both builds across three engines')
