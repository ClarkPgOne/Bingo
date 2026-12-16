// Run in a fresh VM per build with JIT disabled to keep optimizer state out of heap deltas.
// Use the complete bundle from the normal size check and leave historical results alone.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
const file = 'dist/bingox.min.js'
assert.ok(global.gc && process.execArgv.includes('--jitless'), 'Use npm run bench:readers')
const code = readFileSync(file)
const api = await import('../dist/bingox.min.js')
const rows = 10000
const warmups = 3
const rounds = 6
function heap() {
  global.gc()
  global.gc()
  return process.memoryUsage().heapUsed
}
function mount(cells, checks, readers) {
  return api.createRoot((dispose) => {
    for (let i = 0; i < rows; i++) {
      const cell = (cells[i] = api.signal(0))
      for (let k = 0; k < readers; k++)
        api.effect(() => {
          checks[i] += cell.value
        })
    }
    return dispose
  })
}
function trial(readers) {
  const cells = new Array(rows)
  const checks = new Int32Array(rows)
  const start = heap()
  const dispose = mount(cells, checks, readers)
  const initial = heap() - start
  for (let i = 0; i < rows; i++) {
    cells[i].value = 1
    api.flushSync()
  }
  const updated = heap() - start
  assert.ok(checks.every((v) => v === readers))
  dispose()
  cells[0].value = 2
  api.flushSync()
  assert.equal(checks[0], readers)
  return { initial, updated }
}
const workloads = {}
for (const readers of [1, 2, 3]) {
  const samples = []
  for (let i = -warmups; i < rounds; i++) {
    const values = trial(readers)
    await api.nextTick()
    if (i >= 0) samples.push(values)
  }
  const median = (key) => {
    const a = samples.map((sample) => sample[key]).sort((a, b) => a - b)
    return (a[Math.floor((rounds - 1) / 2)] + a[Math.floor(rounds / 2)]) / 2
  }
  const medianBytes = { initial: median('initial'), updated: median('updated') }
  workloads[readers] = { samples, medianBytes }
  console.log(readers, 'effects per signal', medianBytes)
}
const meta = {
  file,
  sha256: createHash('sha256').update(code).digest('hex'),
  date: new Date().toISOString(),
  node: process.version,
  flags: process.execArgv,
  rows,
  warmups,
  rounds,
  units: 'Retained JS heap bytes after collection. Excludes the backing arrays. No DOM.',
}
mkdirSync('test-results', { recursive: true })
writeFileSync(
  'test-results/signal-readers.json',
  JSON.stringify({ meta, workloads }, null, 2) + '\n',
)
