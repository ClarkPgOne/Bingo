import assert from 'node:assert/strict'
import { signal, computed, effect, nextTick, createRoot, onCleanup } from 'bingox'
import { renderToString, renderToStringAsync, renderToStream, defer } from 'bingox/server'

const units = signal(1)
const seen = []
const dispose = createRoot((stop) => {
  const total = computed(() => units.value * 5)
  effect(() => seen.push(total.value))
  onCleanup(() => seen.push('disposed'))
  return stop
})
units.value++
units.value++
await nextTick()
assert.equal(
  renderToString(() => ['<units>', units.value]),
  '&lt;units&gt;3',
)
assert.equal(
  await renderToStringAsync(() =>
    defer(
      async () => 'A&B',
      (text) => text,
    ),
  ),
  'A&amp;B',
)
const parts = []
for await (const part of renderToStream([() => 'a', () => 'b'])) parts.push(part)
assert.deepEqual(parts, ['a', 'b'])
dispose()
units.value++
await nextTick()
assert.deepEqual(seen, [5, 15, 'disposed'])
