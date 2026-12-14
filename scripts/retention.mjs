import assert from 'node:assert/strict'
import { setImmediate } from 'node:timers/promises'
import * as current from '@bingo/core'
import * as before from '../benchmarks/complex/before-core.js'
import { reactive } from '@bingo/store'

if (!global.gc) throw Error('Run with node --expose-gc')
const count = 1000
const handles = []
function makeSample(api, kind) {
  const payload = { reads: 0 }
  const handle =
    kind === 'root'
      ? api.createRoot((dispose) => {
          payload.reads++
          return dispose
        })
      : api.effect(() => {
          payload.reads++
        })
  handle()
  // The application may keep calling old handles during repeat cleanup.
  handles.push(handle)
  return new WeakRef(payload)
}
async function retained(refs) {
  // A WeakRef target remains live until the end of the current JS job.
  for (let pass = 0; pass < 4; pass++) {
    await setImmediate()
    global.gc()
  }
  return refs.filter((ref) => ref.deref() !== undefined).length
}
for (const [id, api] of Object.entries({ before, current })) {
  for (const kind of ['root', 'effect']) {
    const refs = Array.from({ length: count }, () => makeSample(api, kind))
    const n = await retained(refs)
    console.log(id, kind, n + '/' + count, 'payloads still reachable with stopped handles saved')
    if (api === current) assert.equal(n, 0, kind + ' retained its callback data')
  }
}
for (const handle of handles) handle()

const state = reactive({ child: { value: 0 } })
const stop = current.effect(() => {
  void state.child.value
})
const refs = []
for (let i = 1; i <= count; i++) {
  refs.push(new WeakRef(state.child))
  state.child = { value: i }
  current.flushSync()
}
const n = await retained(refs)
console.log('replaced branches', n + '/' + count, 'still reachable under a live parent')
assert.equal(n, 0)
assert.equal(state.child.value, count)
stop()

// A dirty computed can stay alive indefinitely without being read. Its old dependency
// slots must not keep a removed branch's nested objects alive until the next read.
function lazySample() {
  const source = reactive({ branch: { payload: { size: 2 } } })
  const size = current.computed(() => source.branch.payload.size)
  assert.equal(size.value, 2)
  const ref = new WeakRef(source.branch.payload)
  source.branch = { payload: { size: 1 } }
  return { ref, size }
}
const lazy = Array.from({ length: count }, lazySample)
const kept = await retained(lazy.map(({ ref }) => ref))
console.log(
  'dirty computed',
  kept + '/' + count,
  'old payloads still reachable before the next read',
)
assert.equal(kept, 0)
for (const { size } of lazy) assert.equal(size.value, 1)

// Exercise both the inline field and the separate slots used by a shared branch.
// Check the raw data and both proxy levels while the dirty computations remain live.
function sharedSample() {
  const old = { nested: { bytes: new Uint8Array(4096) }, other: { value: 1 } }
  const source = reactive({ branch: old })
  const bytes = current.computed(() => source.branch.nested.bytes.length)
  const other = current.computed(() => source.branch.other.value)
  assert.equal(bytes.value, 4096)
  assert.equal(other.value, 1)
  const refs = [
    new WeakRef(old),
    new WeakRef(old.nested.bytes),
    new WeakRef(source.branch),
    new WeakRef(source.branch.nested),
    new WeakRef(source.branch.other),
  ]
  source.branch = { nested: { bytes: new Uint8Array(0) }, other: { value: 2 } }
  return { refs, bytes, other }
}
const shared = Array.from({ length: count }, sharedSample)
const previous = shared.flatMap(({ refs }) => refs)
const survivors = await retained(previous)
console.log('shared computed', survivors + '/' + previous.length, 'old objects still reachable')
assert.equal(survivors, 0)
for (const { bytes, other } of shared) {
  assert.equal(bytes.value, 0)
  assert.equal(other.value, 2)
}

// A cached object result can keep the old payload alive independently of its
// dependency slots. Warm the child caches and then leave the computed dirty.
function staleResult() {
  const source = reactive({ branch: { payload: new Uint8Array(1024) } })
  const value = current.computed(() => {
    void source.branch.payload
    return source.branch.payload
  })
  const discarded = new WeakRef(value.value)
  source.branch = { payload: new Uint8Array(1) }
  return { value, discarded }
}
const stale = Array.from({ length: count }, staleResult)
const staleCount = await retained(stale.map((s) => s.discarded))
console.log('stale computed results', staleCount + '/' + stale.length, 'still reachable')
assert.equal(staleCount, 0)
for (const { value } of stale) assert.equal(value.value.length, 1)

// Holding a computed beyond root disposal must not keep the last result alive.
// Also dispose from within the read, before the result has been assigned.
function stoppedResult(_, index) {
  const source = current.signal(new Uint8Array(1024))
  const { value, dispose } = current.createRoot((dispose) => ({
    value: current.computed(() => {
      if (index % 2) dispose()
      return source.value
    }),
    dispose,
  }))
  const discarded = new WeakRef(value.value)
  dispose()
  source.value = new Uint8Array(1)
  return { value, discarded }
}
const stopped = Array.from({ length: count }, stoppedResult)
const stoppedCount = await retained(stopped.map((s) => s.discarded))
console.log('stopped computed results', stoppedCount + '/' + count, 'still reachable')
assert.equal(stoppedCount, 0)
for (const { value } of stopped) assert.equal(value.value.length, 1)

// While the effect remains mounted, all the signals dropped from its read path
// must be collectible, even when its dependency buffer is reused.
function shrinkingRead() {
  const wide = current.signal(true)
  let cells = Array.from({ length: count }, (_, i) => current.signal(i))
  const discarded = cells.map((cell) => new WeakRef(cell))
  let total = 0
  const dispose = current.effect(() => {
    total = 0
    if (wide.value) for (const cell of cells) total += cell.value
  })
  assert.equal(total, (count * (count - 1)) / 2)
  cells = []
  wide.value = false
  current.flushSync()
  assert.equal(total, 0)
  return { discarded, dispose }
}
const shrink = shrinkingRead()
const stillLive = await retained(shrink.discarded)
console.log('shortened dependencies', stillLive + '/' + count, 'former signals still reachable')
assert.equal(stillLive, 0)
shrink.dispose()
