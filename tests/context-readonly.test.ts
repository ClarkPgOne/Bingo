import { effect, nextTick } from 'bingox'
import { reactive } from '@bingox/store'
import { expect, expectTypeOf, it, vi } from 'vitest'
import { contextValue } from '../packages/core/src/readonly-context.js'

it('preserves cycles, aliases, functions and opaque native and class values', () => {
  class Model {
    #id = 42
    id() {
      return this.#id
    }
  }
  const child = { count: 1 }
  const value = {
    child,
    list: [child],
    date: new Date(12),
    model: new Model(),
    fn: (n: number) => n,
  }
  const view = contextValue(value)
  expectTypeOf(view.list).toEqualTypeOf<readonly { readonly count: number }[]>()
  expectTypeOf(view.fn).toEqualTypeOf<(n: number) => number>()
  expect(view.list[0]).toBe(view.child)
  expect(view.child).not.toBe(child)
  expect(contextValue(view)).toBe(view)
  expect(contextValue(child)).toBe(view.child)
  expect(view.date).toBe(value.date)
  expect(view.model).toBe(value.model)
  expect(view.model.id()).toBe(42)
  expect(view.fn).toBe(value.fn)
  const cycle = Object.create(null)
  cycle.self = cycle
  cycle.__proto__ = cycle
  const loop = contextValue(cycle)
  expect(loop.self).toBe(loop)
  expect(loop.__proto__).toBe(loop)
  expect(Object.getPrototypeOf(loop)).toBeNull()
})

it('rejects writes and reflective changes without affecting the source', () => {
  const source = { nested: { count: 2 }, list: [1] }
  const view = contextValue(source)
  for (const write of [
    () => Reflect.set(view.nested, 'count', 0),
    () => Reflect.deleteProperty(view, 'nested'),
    () => Reflect.defineProperty(view, 'x', { value: 0 }),
    () => Reflect.setPrototypeOf(view, null),
    () => Object.freeze(view),
    () => Array.prototype.push.call(view.list, 2),
    () => Reflect.set(view.list, 'length', 0),
  ])
    expect(write).toThrow(/read-only/)
  expect(source).toEqual({ nested: { count: 2 }, list: [1] })
  expect(Object.isExtensible(source)).toBe(true)
  source.list.push(2)
  expect([...view.list]).toEqual([1, 2])
})

it('protects non-configurable values and accessor descriptors without eager getter calls', () => {
  const child = { count: 1 }
  const getter = vi.fn(() => child)
  const source = Object.freeze(
    Object.defineProperty({ child }, 'accessor', {
      get: getter,
      set: () => {
        child.count++
      },
      enumerable: true,
    }),
  )
  const rows = contextValue(Object.freeze([source]))
  expect(Array.isArray(rows)).toBe(true)
  expect(Object.getOwnPropertyDescriptor(rows, 'length')?.value).toBe(1)
  const view = rows[0]
  expect(Object.keys(view)).toEqual(['child', 'accessor'])
  const data = Object.getOwnPropertyDescriptor(view, 'child')!
  const accessor = Object.getOwnPropertyDescriptor(view, 'accessor')!
  expect(getter).not.toHaveBeenCalled()
  expect(data.value).toBe(view.child)
  expect(accessor.set).toBeUndefined()
  expect(accessor.get!()).toBe(view.child)
  expect(() => {
    data.value.count++
  }).toThrow(/read-only/)
  expect(() => {
    accessor.get!().count++
  }).toThrow(/read-only/)
  child.count = 3
  expect(rows[0].child.count).toBe(3)
})

it('keeps fine-grained tracking through reactive replacements, membership and arrays', async () => {
  const source = reactive({ rows: [{ value: 1, unused: 2 }], flags: {} as Record<string, boolean> })
  const view = contextValue(source)
  const read = vi.fn(() => [
    view.rows.map((row) => row.value),
    'active' in view.flags,
    Object.keys(view.flags),
  ])
  const stop = effect(read)
  try {
    source.rows[0].unused++
    await nextTick()
    expect(read).toHaveBeenCalledTimes(1)
    source.rows[0].value++
    source.flags.active = true
    await nextTick()
    expect(read).toHaveLastReturnedWith([[2], true, ['active']])
    source.rows = []
    source.rows.push({ value: 3, unused: 0 })
    delete source.flags.active
    await nextTick()
    expect(read).toHaveLastReturnedWith([[3], false, []])
    expect(() => Reflect.set(view.rows[0], 'value', 0)).toThrow(/read-only/)
  } finally {
    stop()
  }
})
