import { describe, it, expect, vi } from 'vitest'
import {
  signal,
  computed,
  effect,
  onCleanup,
  createRoot,
  nextTick,
  flushSync,
  untrack,
} from '@bingo/core'
import { queueJob } from '@bingo/scheduler'
import { createStore } from '@bingo/store'

describe('reactive graph', () => {
  it('batches synchronous writes and ignores identical values', async () => {
    const count = signal(0)
    const calls: number[] = []
    const stop = effect(() => {
      calls.push(count.value)
    })
    count.value++
    count.value++
    count.value = 2
    expect(calls).toEqual([0])
    await nextTick()
    expect(calls).toEqual([0, 2])
    stop()
    count.value++
    await nextTick()
    expect(calls).toEqual([0, 2])
  })

  it('lazily caches computed values and invalidates diamonds without glitches', async () => {
    const a = signal(2)
    const read = vi.fn(() => a.value + 1)
    const b = computed(read)
    const c = computed(() => a.value * 2)
    const d = computed(() => b.value + c.value)
    expect(read).not.toHaveBeenCalled()
    const values: number[] = []
    const stop = effect(() => {
      values.push(d.value)
    })
    expect(d.value).toBe(7)
    expect(read).toHaveBeenCalledOnce()
    a.value = 3
    expect(d.value).toBe(10)
    await nextTick()
    expect(values).toEqual([7, 10])
    expect(read).toHaveBeenCalledTimes(2)
    stop()
  })

  it('tracks branch changes and supports untracked reads', async () => {
    const left = signal(true),
      a = signal('a'),
      b = signal('b')
    const listener = vi.fn(() => (left.value ? a.value : b.value) + untrack(() => a.value))
    const stop = effect(listener)
    left.value = false
    await nextTick()
    a.value = 'x'
    await nextTick()
    expect(listener).toHaveBeenCalledTimes(2)
    b.value = 'y'
    await nextTick()
    expect(listener).toHaveLastReturnedWith('yx')
    stop()
  })

  it('cleans nested effects on re-run and cancels pending work on disposal', async () => {
    const outside = signal(0),
      inside = signal(0)
    const cleanup = vi.fn()
    const spy = vi.fn()
    const dispose = createRoot((stop) => {
      effect(() => {
        void outside.value
        onCleanup(cleanup)
        effect(() => spy(inside.value))
      })
      return stop
    })
    outside.value++
    inside.value++
    await nextTick()
    expect(spy.mock.calls).toEqual([[0], [1]])
    expect(cleanup).toHaveBeenCalledOnce()
    inside.value++
    dispose()
    dispose()
    await nextTick()
    expect(cleanup).toHaveBeenCalledTimes(2)
    expect(spy).toHaveBeenCalledTimes(2)
  })

  it('does not keep subscriptions from failed mount attempts', async () => {
    const x = signal(0)
    const listener = vi.fn()
    expect(() =>
      createRoot(() => {
        effect(() => listener(x.value))
        throw Error('broken')
      }),
    ).toThrow('broken')
    x.value++
    await nextTick()
    expect(listener).toHaveBeenCalledOnce()
  })

  it('detects computed cycles and rejects orphan cleanup', () => {
    const value: { readonly value: number } = computed<number>(() => value.value + 1)
    expect(() => value.value).toThrow(/circular/)
    expect(() => onCleanup(() => {})).toThrow(/root/)
  })

  it('flushes synchronously when explicitly requested', async () => {
    const fn = vi.fn()
    queueJob(fn)
    flushSync()
    expect(fn).toHaveBeenCalledOnce()
    await nextTick()
    expect(fn).toHaveBeenCalledOnce()
  })

  it('reports errors without starving unrelated jobs or later ticks', async () => {
    const fn = vi.fn()
    queueJob(() => {
      throw new Error('oops')
    })
    queueJob(fn)
    await expect(nextTick()).rejects.toThrow('oops')
    queueJob(fn)
    await nextTick()
    expect(fn).toHaveBeenCalledTimes(2)
  })

  it('breaks reactive loops', async () => {
    const count = signal(0)
    const dispose = effect(() => count.value++)
    await expect(nextTick()).rejects.toThrow(/circular/)
    dispose()
  })
})

it('store subscriptions are per-key and reset restores defaults', async () => {
  const { state, patch, reset } = createStore({ name: 'Ada', age: 10 })
  const read = vi.fn(() => state.age)
  const stop = effect(read)
  patch({ name: 'Lin' })
  await nextTick()
  expect(read).toHaveBeenCalledOnce()
  patch({ age: 20 })
  await nextTick()
  expect(read).toHaveLastReturnedWith(20)
  reset()
  await nextTick()
  expect(read).toHaveLastReturnedWith(10)
  expect(state.name).toBe('Ada')
  stop()
})

it('can dispose an effect during its own cleanup without executing it again', async () => {
  const state = signal(0)
  const calls: number[] = []
  const stop = effect(() => {
    calls.push(state.value)
    onCleanup(() => stop())
  })
  state.value = 1
  await nextTick()
  state.value = 2
  await nextTick()
  expect(calls).toEqual([0])
})

it('keeps mixed small and large groups ordered through subscription churn and cleanup', async () => {
  const source = signal(0)
  const values = Array(16).fill(0)
  const removed: number[] = []
  const { release, watchers } = createRoot((release) => {
    const watchers = values.map((_, i) =>
      effect(() => {
        values[i] = source.value + source.value
      }),
    )
    for (let i = 0; i < 12; i++) onCleanup(() => removed.push(i))
    return { release, watchers }
  })
  source.value = 1
  await nextTick()
  for (let i = 0; i < 15; i++) watchers[i]()
  source.value = 2
  await nextTick()
  expect(values).toEqual([...Array(15).fill(2), 4])
  release()
  release()
  expect(removed).toEqual(Array.from({ length: 12 }, (_, i) => 11 - i))
  source.value = 3
  await nextTick()
  expect(values[15]).toBe(4)
})

it('drops unused dependency slots as a large dynamic read shrinks and grows', async () => {
  const count = signal(512)
  const cells = Array.from({ length: 512 }, () => signal(1))
  const read = vi.fn(() => {
    let total = 0
    for (let i = 0; i < count.value; i++) total += cells[i].value
    return total
  })
  const stop = effect(read)
  expect(read).toHaveLastReturnedWith(512)
  count.value = 3
  await nextTick()
  cells[510].value++
  await nextTick()
  expect(read).toHaveBeenCalledTimes(2)
  cells[2].value++
  await nextTick()
  expect(read).toHaveLastReturnedWith(4)
  count.value = 512
  await nextTick()
  expect(read).toHaveLastReturnedWith(514)
  stop()
  cells[20].value++
  await nextTick()
  expect(read).toHaveBeenCalledTimes(4)
})
