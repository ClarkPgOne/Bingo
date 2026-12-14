import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const file = new URL('../benchmarks/results/inputs.json', import.meta.url)
const { meta, browsers } = JSON.parse(readFileSync(file, 'utf8'))
assert.equal(meta.fields, 1000)
assert.equal(meta.depth, 8)
assert.equal(meta.steps, 3000)
assert.equal(meta.rounds, 12)
assert.equal(meta.warmups, 3)
assert.equal(meta.proxyGroups, 8)
assert.ok(Number.isFinite(Date.parse(meta.date)))
assert.match(meta.baseline, /^[a-f0-9]{7,40}$/)
for (const kind of ['form', 'proxy']) {
  for (const id of ['before', 'bingo']) assert.match(meta.bundles[id][kind], /^[a-f0-9]{64}$/)
  assert.notEqual(meta.bundles.before[kind], meta.bundles.bingo[kind])
}

function median(values) {
  assert.equal(values.length, meta.rounds)
  assert.ok(values.every((n) => Number.isFinite(n) && n >= 0))
  const sorted = [...values].sort((a, b) => a - b)
  const middle = sorted.length / 2
  return (sorted[middle - 1] + sorted[middle]) / 2
}

for (const engine of ['chrome', 'firefox', 'webkit']) {
  const { name, version, samples, summary } = browsers[engine]
  assert.ok(name && version)
  for (const id of ['before', 'bingo']) {
    const { inputUs, proxyMs } = samples[id]
    assert.equal(summary.inputUs[id], median(inputUs))
    for (const key of ['wrap', 'subscribe', 'total']) {
      assert.equal(summary[key + 'Ms'][id], median(proxyMs.map((row) => row[key])))
    }
    for (const { wrap, subscribe, total } of proxyMs) {
      assert.ok(Math.abs(wrap + subscribe - total) < 1e-8, 'Proxy phases do not match elapsed time')
    }
  }
  for (const key of ['inputUs', 'wrapMs', 'subscribeMs', 'totalMs']) {
    const { before, bingo, improvementPct } = summary[key]
    assert.equal(improvementPct, before > 0 ? (100 * (before - bingo)) / before : null)
  }
}
console.log(
  'Verified all input and proxy samples, medians and relative changes across three engines',
)
