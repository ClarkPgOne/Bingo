import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const load = (id) => JSON.parse(readFileSync('benchmarks/results/' + id + '.json', 'utf8'))
const deep = load('deep-updates')
const templates = load('templates')
const median = (values) => {
  assert.ok(values.length > 0 && values.every((n) => n >= 0 && Number.isFinite(n)))
  const copy = [...values].sort((a, b) => a - b)
  return (copy[Math.floor((copy.length - 1) / 2)] + copy[Math.floor(copy.length / 2)]) / 2
}

assert.equal(deep.meta.depth, 8)
assert.equal(deep.meta.fields, 50)
assert.equal(deep.meta.steps, 640)
assert.equal(deep.meta.rounds, 12)
assert.equal(new Set(Object.values(deep.meta.bundles)).size, 3)
assert.equal(templates.meta.baseline, '632a4f8')
assert.equal(templates.meta.count, 1000)
assert.equal(templates.meta.slotsPerCard, 2)
assert.notEqual(templates.meta.sha256.before, templates.meta.sha256.bingo)
for (const engine of ['chrome', 'firefox', 'webkit']) {
  const update = deep.browsers[engine]
  const cards = templates.browsers[engine]
  for (const id of ['legacy', 'before', 'bingo']) {
    assert.equal(update.trials[id].length, deep.meta.rounds)
    assert.equal(update.medianUs[id], median(update.trials[id]))
    if (id === 'legacy') continue
    assert.equal(cards.samples[id].length, templates.meta.rounds)
    assert.equal(cards.checks[id].cardClones, templates.meta.count)
    assert.equal(cards.checks[id].isolatedUpdates, 6)
    assert.equal(cards.checks[id].detachedWrites, templates.meta.count * 2)
    for (const metric of ['cold', 'hot']) {
      const summary = cards.summary[metric]
      assert.equal(summary[id], median(cards.samples[id].map((s) => s[metric])))
      assert.equal(
        summary.improvementPct,
        summary.before > 0 ? (100 * (summary.before - summary.bingo)) / summary.before : null,
      )
    }
  }
}
console.log(
  'Verified three builds of the deep update workload and both card templates across three engines',
)
