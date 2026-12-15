import { computed, createRoot, effect, nextTick, signal, untrack } from '@bingo/core'
import { createStore, mutable, reactive } from '@bingo/store'
import { describe, it, expect, vi } from 'vitest'

describe('lazy deep reactive state', () => {
  it('tracks nested reads that fill the primary slot during an accessor call', async () => {
    const row = reactive({
      enabled: true,
      item: { count: 1 },
      get current() {
        return this.enabled ? this.item : null
      },
    })
    const read = vi.fn(() => row.current?.count)
    const stop = effect(read)
    try {
      const item = row.item
      expect(row.current).toBe(item)
      row.enabled = false
      await nextTick()
      expect(read).toHaveLastReturnedWith(undefined)
      item.count++
      row.item = { count: 3 }
      await nextTick()
      expect(read).toHaveBeenCalledTimes(2)
      row.enabled = true
      await nextTick()
      expect(read).toHaveLastReturnedWith(3)
      row.item.count++
      await nextTick()
      expect(read).toHaveLastReturnedWith(4)
      expect(read).toHaveBeenCalledTimes(4)
    } finally {
      stop()
    }
  })
  it('keeps an aliased proxy and native values distinct from a cached raw child', async () => {
    const raw = { value: 1 }
    const alias = reactive(raw)
    const date = new Date(42)
    const row = reactive<{ child: typeof raw | Date }>({ child: alias })
    const read = vi.fn(() => {
      const child = row.child
      return child instanceof Date ? child.getTime() : child.value
    })
    const stop = effect(read)
    try {
      expect(row.child).toBe(alias)
      expect(untrack(() => row.child)).toBe(alias)
      row.child = date
      await nextTick()
      expect(row.child).toBe(date)
      expect(read).toHaveLastReturnedWith(42)
      alias.value++
      await nextTick()
      expect(read).toHaveBeenCalledTimes(2)
      row.child = raw
      await nextTick()
      expect(row.child).toBe(alias)
      expect(read).toHaveLastReturnedWith(2)
      alias.value++
      await nextTick()
      expect(read).toHaveLastReturnedWith(3)
    } finally {
      stop()
    }
  })

  it('uses the active field when two primary paths share the same child', async () => {
    const child = { count: 0 }
    const row = reactive({ left: child, right: child })
    const chooseLeft = signal(true)
    const chosen = vi.fn(() => (chooseLeft.value ? row.left : row.right).count)
    const stop = effect(chosen)
    try {
      expect(row.left).toBe(row.right)
      chooseLeft.value = false
      await nextTick()
      row.left = { count: 1 }
      await nextTick()
      expect(chosen).toHaveBeenCalledTimes(2)
      row.right = { count: 2 }
      await nextTick()
      expect(chosen).toHaveLastReturnedWith(2)
      row.right.count++
      await nextTick()
      expect(chosen).toHaveLastReturnedWith(3)
    } finally {
      stop()
    }
  })

  it('adds no metadata to sealed data and preserves read-only property invariants', async () => {
    const leaf = Object.seal({ count: 1 })
    const source = { leaf }
    const originalKeys = Reflect.ownKeys(source)
    const state = reactive(source)
    const read = vi.fn(() => state.leaf.count)
    const stop = effect(read)
    expect(reactive(state.leaf)).toBe(state.leaf)
    expect(Reflect.ownKeys(source)).toEqual(originalKeys)
    expect(Reflect.ownKeys(state)).toEqual(originalKeys)
    expect(Reflect.ownKeys(leaf)).toEqual(['count'])
    state.leaf.count = 2
    await nextTick()
    expect(read).toHaveLastReturnedWith(2)
    Object.freeze(source)
    expect(state.leaf).toBe(leaf)
    expect(Reflect.set(state, 'leaf', { count: 3 })).toBe(false)
    stop()
  })
  it('invalidates a warmed object path when the raw target freezes or a proxy descriptor changes', () => {
    const branch = { amount: 1 }
    for (const freeze of [false, true]) {
      const raw = { branch }
      const row = reactive(raw)
      const stop = effect(() => void row.branch.amount)
      try {
        const cached = row.branch
        expect(cached).not.toBe(branch)
        expect(row.branch).toBe(cached)
        if (freeze) Object.freeze(raw)
        else Object.defineProperty(row, 'branch', { configurable: false, writable: false })
        expect(row.branch).toBe(branch)
        expect(Reflect.set(row, 'branch', { amount: 2 })).toBe(false)
      } finally {
        stop()
      }
    }
  })

  it('keeps distinct getter receivers and native array methods after caching a sibling', async () => {
    const list = reactive([1])
    const row = reactive({
      branch: { amount: 1 },
      get child() {
        return this.branch
      },
      list,
    })
    const report = vi.fn(() => row.child.amount + row.list.length)
    const stop = effect(report)
    try {
      expect(row.branch).toBe(row.child)
      expect(row.branch).toBe(row.child)
      const sibling = Object.create(row)
      Object.defineProperty(sibling, 'branch', { value: { amount: 9 } })
      expect(sibling.child.amount).toBe(9)
      list.push(2)
      await nextTick()
      expect(report).toHaveLastReturnedWith(3)
      row.branch = { amount: 4 }
      await nextTick()
      expect(report).toHaveLastReturnedWith(6)
    } finally {
      stop()
    }
  })

  it('does not confuse a derived receiver with the proxy when reading or assigning', async () => {
    const parent = reactive({ count: 1 })
    const child = Object.create(parent)
    const raw = { ref: { count: 0 } }
    const state = reactive(raw)
    const read = vi.fn(() => parent.count)
    const stop = effect(read)
    expect(reactive(child)).toBe(child)
    state.ref = child
    expect(raw.ref).toBe(child)
    expect(Reflect.set(parent, 'count', 2, child)).toBe(true)
    await nextTick()
    expect(child.count).toBe(2)
    expect(parent.count).toBe(1)
    expect(read).toHaveBeenCalledOnce()
    state.ref = parent
    expect(raw.ref).not.toBe(parent)
    expect(state.ref).toBe(parent)
    stop()
  })
  it('avoids speculative reads when wrapping, assigning or checking existing proxies', () => {
    const get = vi.fn((target: { count: number }, key: PropertyKey, receiver: object) =>
      Reflect.get(target, key, receiver),
    )
    const source = new Proxy({ count: 1 }, { get })
    const nested = reactive(source)
    const state = reactive({ child: { count: 2 } })
    state.child = nested
    expect(reactive(nested)).toBe(nested)
    expect(state.child).toBe(nested)
    expect(get).not.toHaveBeenCalled()
    expect(state.child.count).toBe(1)
    expect(get).toHaveBeenCalledOnce()
  })
  it('reuses aliases, cycles and previously wrapped input and leaves native receivers intact', () => {
    interface Node {
      n: number
      self?: Node
    }
    const node: Node = { n: 1 }
    node.self = node
    class Box {
      #n = 4
      read() {
        return this.#n
      }
    }
    const raw = {
      node,
      alias: node,
      list: [node],
      date: new Date(123),
      box: new Box(),
      map: new Map([['a', 1]]),
    }
    const state = reactive(raw)
    expect(state).not.toBe(raw)
    expect(reactive(raw)).toBe(state)
    expect(reactive(state)).toBe(state)
    expect(state.node).toBe(state.node.self)
    expect(state.node).toBe(state.alias)
    expect(state.node).toBe(state.list[0])
    expect(state.date.getTime()).toBe(123)
    expect(state.box.read()).toBe(4)
    expect(state.map.get('a')).toBe(1)
    state.alias = state.node
    expect(raw.alias).toBe(node)
    const sealed = Object.freeze({ node })
    expect(reactive(sealed).node).toBe(node)
    expect(Reflect.set(reactive(sealed), 'node', {})).toBe(false)
  })
  it('defers traversal of deep branches and works with null-prototype objects and symbols', async () => {
    const getter = vi.fn(() => ({ deep: 1 }))
    const key = Symbol('code')
    const object = Object.assign(Object.create(null), { [key]: 2 })
    const state = reactive({
      object,
      get unused() {
        return getter()
      },
    })
    const report = vi.fn(() => state.object[key])
    const stop = effect(report)
    state.object[key]++
    await nextTick()
    expect(report).toHaveLastReturnedWith(3)
    expect(getter).not.toHaveBeenCalled()
    stop()
  })
  it('tracks only the read path and detaches old subtrees when a parent is replaced', async () => {
    const state = reactive({ profile: { location: { city: 'A', zip: '2' }, name: 'ada' } })
    const old = state.profile.location
    const read = vi.fn(() => state.profile.location.city)
    const stop = effect(read)
    state.profile.name = 'ben'
    old.zip = '3'
    state.profile.location = old
    await nextTick()
    expect(read).toHaveBeenCalledOnce()
    old.city = 'B'
    old.city = 'C'
    await nextTick()
    expect(read).toHaveLastReturnedWith('C')
    state.profile.location = { city: 'D', zip: '2' }
    await nextTick()
    old.city = 'E'
    await nextTick()
    expect(read).toHaveBeenCalledTimes(3)
    expect(read).toHaveLastReturnedWith('D')
    stop()
  })
  it('retargets cached paths for multiple readers in a single batch', async () => {
    const shared = { total: { value: 1 } }
    const state = reactive({ current: shared, saved: shared })
    const current = vi.fn(() => state.current.total.value)
    const sum = vi.fn(() => state.current.total.value + state.saved.total.value)
    const snapshot = vi.fn(() => untrack(() => state.current.total.value))
    const stop = createRoot((dispose) => {
      effect(current)
      effect(sum)
      effect(snapshot)
      return dispose
    })
    state.current.total.value++
    state.current = { total: { value: 3 } }
    state.current.total.value++
    await nextTick()
    expect(current).toHaveBeenCalledTimes(2)
    expect(current).toHaveLastReturnedWith(4)
    expect(sum).toHaveBeenCalledTimes(2)
    expect(sum).toHaveLastReturnedWith(6)
    state.saved.total.value++
    await nextTick()
    expect(sum).toHaveLastReturnedWith(7)
    expect(current).toHaveBeenCalledTimes(2)
    expect(snapshot).toHaveBeenCalledOnce()
    stop()
  })
  it('switches cached paths without losing subscribers to an existing field', async () => {
    const state = reactive({ left: { id: 1 }, right: { id: 2 }, other: { id: 3 } })
    const key = signal<keyof typeof state>('left')
    const selected = vi.fn(() => state[key.value].id)
    const pinned = vi.fn(() => state.right.id)
    const stop = createRoot((dispose) => {
      effect(selected)
      effect(pinned)
      return dispose
    })
    key.value = 'right'
    await nextTick()
    state.left.id = 9
    state.right = { id: 4 }
    await nextTick()
    expect(selected).toHaveLastReturnedWith(4)
    expect(pinned).toHaveLastReturnedWith(4)
    key.value = 'other'
    await nextTick()
    state.right.id = 5
    await nextTick()
    expect(pinned).toHaveLastReturnedWith(5)
    expect(selected).toHaveBeenCalledTimes(4)
    expect(selected).toHaveLastReturnedWith(3)
    state.other.id++
    await nextTick()
    expect(selected).toHaveLastReturnedWith(4)
    stop()
  })
  it('keeps object identity and subscriptions across primitive and missing values', async () => {
    const state = reactive<{ branch?: { value: number } | null }>({ branch: null })
    const read = vi.fn(() => state.branch?.value)
    const stop = effect(read)
    const leaf = { value: 1 }
    state.branch = leaf
    await nextTick()
    expect(state.branch).toBe(reactive(leaf))
    const old = state.branch!
    delete state.branch
    await nextTick()
    expect(read).toHaveLastReturnedWith(undefined)
    old.value++
    await nextTick()
    expect(read).toHaveBeenCalledTimes(3)
    state.branch = old
    await nextTick()
    expect(read).toHaveLastReturnedWith(2)
    expect(state.branch).toBe(old)
    stop()
  })
  it('tracks membership and enumeration separately from values, including undefined and NaN', async () => {
    const state = reactive<{ n?: number; other?: number }>({})
    const has = vi.fn(() => 'n' in state)
    const shape = vi.fn(() => Object.keys(state).join())
    const read = vi.fn(() => state.n)
    const release = createRoot((stop) => {
      effect(has)
      effect(shape)
      effect(read)
      return stop
    })
    state.n = undefined
    await nextTick()
    expect(shape).toHaveLastReturnedWith('n')
    expect(has).toHaveLastReturnedWith(true)
    state.n = NaN
    await nextTick()
    state.n = NaN
    await nextTick()
    expect(read).toHaveBeenCalledTimes(3)
    expect(shape).toHaveBeenCalledTimes(2)
    expect(has).toHaveBeenCalledTimes(2)
    delete state.n
    await nextTick()
    delete state.n
    await nextTick()
    expect(has).toHaveLastReturnedWith(false)
    expect(shape).toHaveLastReturnedWith('')
    expect(read).toHaveBeenCalledTimes(4)
    release()
  })
  it('invalidates the observed child on truncation, replacement and descriptor changes', async () => {
    const items = reactive([{ id: 1 }, { id: 2 }])
    const slot = vi.fn(() => items[1]?.id)
    const stop = effect(slot)
    const old = items[1]
    expect(items[1]).toBe(old)
    items.length = 1
    await nextTick()
    expect(slot).toHaveLastReturnedWith(undefined)
    items.push({ id: 3 })
    await nextTick()
    old.id = 5
    await nextTick()
    expect(slot).toHaveBeenCalledTimes(3)
    expect(slot).toHaveLastReturnedWith(3)
    const next = { id: 7 }
    items[1] = next
    await nextTick()
    expect(items[1]).not.toBe(next)
    Object.defineProperty(items, '1', { value: next, configurable: false, writable: false })
    expect(items[1]).toBe(next)
    stop()
  })
  it('preserves the receiver of accessors and does not evaluate a getter to perform a write', async () => {
    const getter = vi.fn()
    const obj = reactive({
      x: 4,
      get value() {
        getter()
        return this.x
      },
      set value(next: number) {
        this.x = next
      },
    })
    const read = vi.fn(() => obj.value)
    const stop = effect(read)
    obj.value = 8
    expect(getter).toHaveBeenCalledOnce()
    await nextTick()
    expect(read).toHaveLastReturnedWith(8)
    obj.x = 10
    await nextTick()
    expect(read).toHaveLastReturnedWith(10)
    stop()
  })
  it('reads a cached child through the actual receiver and can replace its descriptor', async () => {
    const leaf = { count: 1 }
    const raw = { leaf }
    const receivers: unknown[] = []
    const outer = reactive(
      new Proxy(raw, {
        get(target, key, receiver) {
          if (key === 'leaf') receivers.push(receiver)
          return Reflect.get(target, key, receiver)
        },
      }),
    )
    const read = vi.fn(() => outer.leaf.count)
    const stop = effect(read)
    const cached = outer.leaf
    const derived = Object.create(outer)
    expect(derived.leaf).toBe(cached)
    expect(receivers.at(-1)).toBe(derived)
    expect(Reflect.get(outer, 'leaf', outer)).toBe(cached)
    expect(receivers.at(-1)).toBe(outer)
    const replacement = { count: 2 }
    Object.defineProperty(outer, 'leaf', {
      configurable: true,
      get() {
        return this === outer ? replacement : leaf
      },
    })
    expect(outer.leaf).toBe(reactive(replacement))
    expect(derived.leaf).toBe(cached)
    cached.count++
    await nextTick()
    expect(read).toHaveLastReturnedWith(2)
    outer.leaf.count++
    await nextTick()
    expect(read).toHaveLastReturnedWith(3)
    stop()
  })
  it('keeps repeated scalar writes and array descriptor changes observable', async () => {
    const list = reactive([0, 1])
    const read = vi.fn(() => list[0])
    const stop = effect(read)
    for (let i = 1; i <= 4; i++) {
      list[0] = i
      await nextTick()
      expect(read).toHaveLastReturnedWith(i)
    }
    Object.defineProperty(list, '0', { writable: false })
    expect(Reflect.set(list, '0', 8)).toBe(false)
    expect(Reflect.set(list, '0', 4)).toBe(false)
    await nextTick()
    expect(read).toHaveBeenCalledTimes(5)
    Object.defineProperty(list, '0', { writable: true })
    list[0] = -0
    await nextTick()
    list[0] = 0
    await nextTick()
    expect(read).toHaveBeenCalledTimes(7)
    stop()
  })
  it('propagates array additions, truncation, holes and later writes after truncation', async () => {
    const list = reactive([1, 2, 3])
    const count = vi.fn(() => list.length)
    const slot = vi.fn(() => list[2])
    const has = vi.fn(() => 2 in list)
    const keys = vi.fn(() => Object.keys(list).join())
    const stop = createRoot((dispose) => {
      effect(count)
      effect(slot)
      effect(has)
      effect(keys)
      return dispose
    })
    list[1] = 8
    await nextTick()
    expect(slot).toHaveBeenCalledOnce()
    expect(count).toHaveBeenCalledOnce()
    expect(keys).toHaveBeenCalledOnce()
    list.length = 1
    await nextTick()
    expect(count).toHaveLastReturnedWith(1)
    expect(slot).toHaveLastReturnedWith(undefined)
    expect(has).toHaveLastReturnedWith(false)
    expect(keys).toHaveLastReturnedWith('0')
    list[2] = 33
    await nextTick()
    expect(has).toHaveLastReturnedWith(true)
    expect(count).toHaveLastReturnedWith(3)
    expect(slot).toHaveLastReturnedWith(33)
    expect(keys).toHaveLastReturnedWith('0,2')
    Reflect.deleteProperty(list, '2')
    await nextTick()
    expect(slot).toHaveLastReturnedWith(undefined)
    expect(count).toHaveBeenCalledTimes(3)
    stop()
  })
  it('truncates arrays with just one kind of secondary subscription', async () => {
    const enumeration = reactive([1, 2, 3])
    const membership = reactive([1, 2, 3])
    const values = reactive([1, 2, 3])
    const keys = vi.fn(() => Object.keys(enumeration).join())
    const has = vi.fn(() => 2 in membership)
    const pair = vi.fn(() => [values[0], values[2]])
    const stop = createRoot((dispose) => {
      effect(keys)
      effect(has)
      effect(pair)
      return dispose
    })
    enumeration.length = membership.length = values.length = 1
    await nextTick()
    expect(keys).toHaveLastReturnedWith('0')
    expect(has).toHaveLastReturnedWith(false)
    expect(pair).toHaveLastReturnedWith([1, undefined])
    enumeration[2] = membership[2] = values[2] = 7
    await nextTick()
    expect(keys).toHaveLastReturnedWith('0,2')
    expect(has).toHaveLastReturnedWith(true)
    expect(pair).toHaveLastReturnedWith([1, 7])
    stop()
  })
  it('keeps the first entry subscribed when value and membership tables grow', async () => {
    const rows = reactive([0, 1, 2, 3])
    const primary = vi.fn(() => rows[0])
    const second = vi.fn(() => rows[1])
    const has = vi.fn(() => 1 in rows)
    const third = vi.fn(() => rows[2])
    const hasThird = vi.fn(() => 2 in rows)
    const stop = createRoot((dispose) => {
      effect(primary)
      effect(second)
      effect(has)
      effect(third)
      effect(hasThird)
      return dispose
    })
    rows[1] = 11
    await nextTick()
    expect(second).toHaveLastReturnedWith(11)
    expect(has).toHaveBeenCalledOnce()
    expect(third).toHaveBeenCalledOnce()
    rows.length = 1
    await nextTick()
    expect(has).toHaveLastReturnedWith(false)
    expect(hasThird).toHaveLastReturnedWith(false)
    expect(second).toHaveLastReturnedWith(undefined)
    expect(third).toHaveLastReturnedWith(undefined)
    rows[1] = 21
    rows[2] = 22
    await nextTick()
    expect(second).toHaveLastReturnedWith(21)
    expect(third).toHaveLastReturnedWith(22)
    expect(has).toHaveLastReturnedWith(true)
    expect(hasThird).toHaveLastReturnedWith(true)
    expect(primary).toHaveBeenCalledOnce()
    stop()
  })
  it('keeps membership and shape independent when a secondary field changes keys', async () => {
    const state = reactive<Record<string, number>>({ fixed: 1, price: 2, stock: 3 })
    const key = signal('price')
    const present = vi.fn(() => 'price' in state)
    const shape = vi.fn(() => Object.keys(state))
    const read = vi.fn(() => state[key.value])
    const stop = createRoot((dispose) => {
      effect(present)
      effect(shape)
      effect(() => state.fixed)
      effect(read)
      return dispose
    })
    state.price = 4
    await nextTick()
    expect(read).toHaveLastReturnedWith(4)
    expect(present).toHaveBeenCalledOnce()
    expect(shape).toHaveBeenCalledOnce()
    key.value = 'stock'
    await nextTick()
    delete state.price
    await nextTick()
    expect(read).toHaveBeenCalledTimes(3)
    expect(present).toHaveLastReturnedWith(false)
    expect(shape).toHaveLastReturnedWith(['fixed', 'stock'])
    state.stock = 5
    await nextTick()
    expect(read).toHaveLastReturnedWith(5)
    expect(present).toHaveBeenCalledTimes(2)
    expect(shape).toHaveBeenCalledTimes(2)
    stop()
  })
  it('reuses a single membership subscription when the query changes', async () => {
    const state = reactive<Record<string, number>>({ a: 1 })
    const key = signal('a')
    const has = vi.fn(() => key.value in state)
    const stop = effect(has)
    key.value = 'b'
    await nextTick()
    delete state.a
    await nextTick()
    expect(has).toHaveBeenCalledTimes(2)
    expect(has).toHaveLastReturnedWith(false)
    state.b = 1
    await nextTick()
    expect(has).toHaveLastReturnedWith(true)
    stop()
  })
  it('supports splice, reverse, push and immediate computed reads inside one batch', async () => {
    const state = reactive({ rows: [{ price: 2 }, { price: 3 }] })
    const sum = computed(() => state.rows.reduce((acc, row) => acc + row.price, 0))
    const observed = vi.fn(() => sum.value)
    const stop = effect(observed)
    state.rows.push({ price: 5 })
    expect(sum.value).toBe(10)
    state.rows.reverse()
    state.rows.splice(1, 1, { price: 9 })
    state.rows[1].price++
    expect(sum.value).toBe(17)
    await nextTick()
    expect(observed).toHaveBeenCalledTimes(2)
    stop()
  })
  it('does not subscribe a producer to the length read inside push', async () => {
    const list = reactive<number[]>([])
    const value = signal(1)
    const stop = effect(() => list.push(value.value))
    value.value = 2
    await nextTick()
    expect([...list]).toEqual([1, 2])
    stop()
  })
  it('does not lose a dynamic subscription while many keys are removed and re-added', async () => {
    const data = reactive<Record<string, number>>({})
    const index = signal(0)
    const track = vi.fn(() => data['k' + index.value] ?? 0)
    const read = vi.fn(() => data.fixed)
    const stop = createRoot((dispose) => {
      effect(read)
      effect(track)
      return dispose
    })
    for (let i = 1; i <= 150; i++) {
      delete data['k' + (i - 1)]
      index.value = i
      await nextTick()
      data['k' + i] = i
      await nextTick()
      expect(track).toHaveLastReturnedWith(i)
    }
    data.fixed = 9
    await nextTick()
    expect(read).toHaveBeenCalledTimes(2)
    expect(read).toHaveLastReturnedWith(9)
    expect(track).toHaveBeenCalledTimes(301)
    stop()
    data.k150 = 999
    await nextTick()
    expect(track).toHaveBeenCalledTimes(301)
  })
  it('untracked reads remain snapshots, and flat stores keep their existing shallow semantics', async () => {
    const raw = { user: { name: 'Bingo' } }
    const flat = createStore(raw)
    const deep = reactive(raw)
    const shallow = vi.fn(() => flat.state.user.name)
    const snapshot = vi.fn(() => untrack(() => deep.user.name))
    const stop = createRoot((dispose) => {
      effect(shallow)
      effect(snapshot)
      return dispose
    })
    deep.user.name = 'X'
    await nextTick()
    expect(shallow).toHaveBeenCalledOnce()
    expect(snapshot).toHaveBeenCalledOnce()
    stop()
  })
})

it('batches record writes without path copies and publishes partially completed mutations', async () => {
  const record = mutable({ data: { n: 1 }, other: 'x' })
  const original = record.value.data
  const listener = vi.fn(() => record.value.data.n)
  const stop = effect(listener)
  record.mutate((row) => row.data.n++)
  record.mutate((row) => row.data.n++)
  await nextTick()
  expect(record.value.data).toBe(original)
  expect(listener).toHaveBeenCalledTimes(2)
  expect(listener).toHaveLastReturnedWith(3)
  record.mutate((row) => (row.other = 'y'))
  await nextTick()
  expect(listener).toHaveBeenCalledTimes(3)
  expect(() =>
    record.mutate((row) => {
      row.data.n = 7
      throw Error('partial')
    }),
  ).toThrow('partial')
  await nextTick()
  expect(listener).toHaveLastReturnedWith(7)
  stop()
  record.mutate((row) => row.data.n++)
  await nextTick()
  expect(listener).toHaveBeenCalledTimes(4)
})
