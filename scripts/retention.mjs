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
