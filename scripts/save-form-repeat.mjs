import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'

// Keep follow-up samples separate. Never replace a slow measurement selectively.
const scene = process.argv[2] ?? 'form'
assert.ok(scene === 'form' || scene === 'tree')
const read = (dir, name) => JSON.parse(readFileSync(dir + '/' + name + '.json', 'utf8'))
const official = 'benchmarks/results'
const partial = 'test-results/browsers'
const initial = read(official, 'browsers-samples')
const { meta, browsers } = read(partial, 'browsers')
const { meta: measured, raw } = read(partial, 'browsers-samples')
assert.deepEqual(meta, measured)
const config = ({ date, fingerprint, ...rest }) => rest
assert.deepEqual(config(meta), config(initial.meta), 'Benchmark configuration changed')
assert.ok(Date.parse(meta.date) > Date.parse(initial.meta.date), 'Repeat must follow the full run')
assert.deepEqual(Object.keys(raw), ['firefox'])
assert.deepEqual(Object.keys(raw.firefox.scenes), [scene])
assert.equal(raw.firefox.version, initial.raw.firefox.version)
const group = initial.raw.firefox.scenes[scene]
const ids = Object.keys(group)
const repeats = raw.firefox.scenes[scene]
assert.deepEqual(Object.keys(repeats).sort(), [...ids].sort())
let longest = { id: '', ms: 0 }
const close = (x, y) => assert.ok(Math.abs(x - y) < 0.00000051)
const rate = (xs) => (1000 * xs.length) / xs.reduce((a, b) => a + b, 0)
for (const id of ids) {
  const ms = Math.max(...group[id].frames.times)
  if (ms > longest.ms) longest = { id, ms }
  const { times, idle } = repeats[id].frames
  const row = browsers.firefox.scenes[scene][id]
  // The form report also shows the repeat's mount and per-event timings.
  for (const [samples, fields, count] of [
    [repeats[id].cold, ['cold', 'coldLayout'], meta.coldRounds],
    [repeats[id].warm, ['mount', 'update', 'layout', 'unmount'], meta.rounds],
  ]) {
    assert.equal(samples.length, count)
    const trim = Math.floor(count / 5)
    const mean = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length
    for (const field of fields) {
      const values = samples.map((r) => r[field]).sort((a, b) => a - b)
      assert.ok(values.every((n) => Number.isFinite(n) && n >= 0))
      const middle = mean(values.slice(trim, count - trim))
      close(row[field], samples === repeats[id].warm && !middle ? mean(values) : middle)
    }
  }
  assert.equal(times.length, meta.frameCount)
  assert.equal(idle.length, meta.idleCount)
  close(row.fps, rate(times))
  close(row.idle, rate(idle))
  const ordered = (xs) => [...xs].sort((a, b) => a - b)
  const idleTimes = ordered(idle)
  const mid =
    (idleTimes[Math.floor((idle.length - 1) / 2)] + idleTimes[Math.floor(idle.length / 2)]) / 2
  close(row.frameP95, ordered(times)[Math.ceil(times.length * 0.95) - 1])
  close(row.slow, (100 * times.filter((t) => t > mid * 1.5).length) / times.length)
}
const referenceDate = initial.meta.date
const path = official + '/firefox-' + scene + '-repeat'
writeFileSync(path + '-samples.json', JSON.stringify({ referenceDate, meta, raw }) + '\n')
writeFileSync(
  path + '.json',
  JSON.stringify({ referenceDate, longest, meta, browsers }, null, 2) + '\n',
)
console.log(
  'Verified and saved Firefox ' + scene + ' timings and frame measurements for',
  ids.length,
  'adapters',
)
