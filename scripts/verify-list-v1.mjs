import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const runtime = process.argv.includes('--runtime')
const folder = runtime ? 'test-results/bench/' : 'benchmarks/results/v1.0.0/'
const ids = runtime ? ['native', 'bingo'] : ['native', 'bingo', 'react', 'vue', 'solid']
const load = (name) => JSON.parse(readFileSync(folder + name + '.json', 'utf8'))
const { meta, summary } = load('summary')
const { meta: source, raw } = load('samples')
assert.deepEqual(meta, source)
assert.deepEqual(meta.cases, [1000, 10000, '10000-string'])
assert.equal(meta.rounds, 11)
assert.equal(meta.memoryRounds, 5)
for (const key of meta.cases) {
  for (const set of [raw, summary]) assert.deepEqual(Object.keys(set[key]).sort(), [...ids].sort())
  for (const id of ids) {
    const { timings, memory, moves } = raw[key][id]
    const row = summary[key][id]
    assert.equal(timings.length, meta.rounds)
    assert.equal(memory.length, meta.memoryRounds)
    assert.equal(moves, row.moves)
    for (const metric of ['mount', 'update', 'swap', 'unmount']) {
      for (const field of ['commit', 'total']) {
        const values = timings.map((t) => t[metric][field]).sort((a, b) => a - b)
        assert.ok(values.every((x) => Number.isFinite(x) && x >= 0))
        assert.equal(row[metric][field], Number(values[5].toFixed(3)))
      }
    }
    for (const [name, phase, field] of [
      ['heap', 'mounted', 'js'],
      ['changedHeap', 'changed', 'js'],
      ['embedder', 'mounted', 'embedder'],
      ['retained', 'after', 'js'],
      ['nodes', 'mounted', 'nodes'],
      ['retainedNodes', 'after', 'nodes'],
      ['retainedListeners', 'after', 'listeners'],
    ]) {
      const delta = memory.map((x) => x[phase][field] - x.base[field]).sort((a, b) => a - b)
      assert.equal(row[name], delta[2])
    }
  }
}
console.log('Verified ' + ids.length * meta.cases.length + ' list comparisons')
