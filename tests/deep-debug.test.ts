import { expect, it, vi } from 'vitest'
import { createRoot, effect, nextTick, untrack } from 'bingox'
import { computed, signal, trace, type TraceEvent } from 'bingox/debug'
import { reactive as plain } from '@bingox/store'
import { deepSignal, reactive } from '@bingox/store/debug'

function capture<T>(setup: () => T) {
  const events: TraceEvent[] = []
  const { value, dispose } = createRoot((dispose) => ({
    value: trace(setup, (event) => events.push(event)),
    dispose,
  }))
  return { value, events, dispose }
}

it('traces cart quantities and direct subtotal inputs while keeping calculations lazy', () => {
  const {
    value: { items, subtotal, read },
    events,
    dispose,
  } = capture(() => {
    const items = deepSignal(
      [
        { price: 12, quantity: 1 },
        { price: 4, quantity: 2 },
      ],
      'items',
    )
    const read = vi.fn(() => items.value.reduce((sum, item) => sum + item.price * item.quantity, 0))
    return { items, subtotal: computed(read, 'subtotal'), read }
  })
  expect(read).not.toHaveBeenCalled()
  expect(subtotal.value).toBe(20)
  items.value[0].quantity = 1
  items.value = items.value
  expect(events).toEqual([])
  items.value[0].quantity = 2
  expect(read).toHaveBeenCalledOnce()
  expect(subtotal.value).toBe(32)
  expect(events).toEqual([
    { kind: 'state', name: 'items[0].quantity', before: '1', after: '2', inputs: [] },
    {
      kind: 'computed',
      name: 'subtotal',
      before: '20',
      after: '32',
      inputs: [
        'items',
        'items.length',
        'items[0]',
        'items[0].price',
        'items[0].quantity',
        'items[1]',
        'items[1].price',
        'items[1].quantity',
      ],
    },
  ])
  dispose()
})

it('follows moved rows, stops tracking removed branches, and ignores writes after disposal', () => {
  const { value: list, dispose, events } = capture(() => deepSignal([{ n: 1 }, { n: 2 }], 'rows'))
  const first = list.value[0]
  list.value.reverse()
  first.n++
  expect(events.at(-1)?.name).toBe('rows[1].n')
  list.value.length = 1
  expect(events.at(-1)).toMatchObject({ name: 'rows.length', before: '2', after: '1' })
  const row = list.value[0]
  list.value = [{ n: 3 }]
  expect(events.at(-1)?.name).toBe('rows')
  events.length = 0
  first.n++
  row.n++
  expect(events).toEqual([])
  list.value.push({ n: 4 })
  const last = list.value[1]
  list.value.splice(1, 1)
  events.length = 0
  last.n++
  expect(events).toEqual([])
  list.value[0].n++
  expect(events.map((e) => e.name)).toEqual(['rows[0].n'])
  dispose()
  list.value[0].n++
  list.value = []
  expect(events).toHaveLength(1)
})

it('preserves canonical aliases, cycles, frozen fields, native receivers and getter counts', () => {
  const leaf: { n: number; self?: unknown } = { n: 1 }
  leaf.self = leaf
  const getter = vi.fn(() => leaf)
  const raw = {
    left: leaf,
    right: leaf,
    get lazy() {
      return getter()
    },
    date: new Date(1),
    frozen: Object.freeze({ leaf }),
  }
  const existing = plain(raw)
  const { value, events, dispose } = capture(() => reactive(raw, 'state'))
  expect(value).toBe(existing)
  expect(plain(value)).toBe(existing)
  expect(value.left.self).toBe(value.right)
  expect(value.right).toBe(plain(leaf))
  expect(value.date.getTime()).toBe(1)
  expect(value.frozen.leaf).toBe(leaf)
  expect(Reflect.set(value.frozen, 'leaf', {})).toBe(false)
  expect(getter).not.toHaveBeenCalled()
  value.lazy.n++
  expect(getter).toHaveBeenCalledOnce()
  expect(events.map((event) => event.name)).toEqual(['state.lazy.n'])
  dispose()
  expect(reactive(raw, 'standalone')).toBe(existing)
  expect(deepSignal(raw, 'plain').value).toBe(existing)
})

it('isolates shared objects by listener and releases just the disposed owner', () => {
  const raw = { count: 1 }
  const observe = (name: string) =>
    capture(() => {
      const state = reactive(raw, name)
      const double = computed(() => state.count * 2, 'double')
      return { state, double }
    })
  const a = observe('a')
  const b = observe('b')
  expect(a.value.state).toBe(b.value.state)
  expect(a.value.double.value).toBe(2)
  b.value.state.count++
  expect(a.value.double.value).toBe(4)
  expect(a.events.at(-1)?.inputs).toEqual(['a.count'])
  a.dispose()
  b.value.state.count++
  expect(a.events).toHaveLength(2)
  expect(b.events.map((e) => e.name)).toEqual(['b.count', 'b.count'])
  b.dispose()
  plain(raw).count++
  expect(b.events).toHaveLength(2)
})

it('preserves membership and key tracking without subscribing to listeners or untracked reads', async () => {
  const events: TraceEvent[] = []
  const read = vi.fn()
  const state = createRoot((dispose) => {
    const flags = plain({ noise: 0 })
    return trace(
      () => {
        const profile = reactive<{ draft?: string; hidden: number }>({ hidden: 1 }, 'profile')
        const count = computed(
          () =>
            Object.keys(profile).length +
            ('draft' in profile ? 1 : 0) +
            untrack(() => profile.hidden),
          'count',
        )
        effect(() => read(count.value))
        return { flags, profile, dispose }
      },
      (event) => {
        void flags.noise
        events.push(event)
      },
    )
  })
  state.profile.draft = 'abc'
  await nextTick()
  expect(events.at(-1)?.inputs).toEqual(['profile', 'profile.draft'])
  state.profile.hidden++
  state.flags.noise++
  await nextTick()
  expect(read).toHaveBeenCalledTimes(2)
  delete state.profile.draft
  await nextTick()
  expect(events.at(-2)).toMatchObject({ name: 'profile.draft', before: 'abc', after: 'undefined' })
  state.dispose()
})

it('keeps explicit empty labels in trace output and ignores omitted labels', () => {
  for (const label of ['', 'valid', undefined]) {
    const { value, events, dispose } = capture(() => ({
      count: signal(0, label),
      row: reactive({ n: 0 }, label),
      deep: deepSignal({ n: 0 }, label),
    }))
    value.count.value++
    value.row.n++
    value.deep.value.n++
    expect(events.map((event) => event.name)).toEqual(
      label === undefined ? [] : [label, label + '.n', label + '.n'],
    )
    dispose()
  }
})
