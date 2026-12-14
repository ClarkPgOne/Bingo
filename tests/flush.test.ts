import { expect, it, vi } from 'vitest'
import { createRoot, effect, flushSync, nextTick, onCleanup, signal } from '@bingo/core'
import { Scope } from '@bingo/reactivity'
import { queueJob } from '@bingo/scheduler'

it('shares the scheduled drain across synchronous commits and settles every tick waiter', async () => {
  const jobs: number[] = []
  const value = signal(0)
  const stop = effect(() => {
    jobs.push(value.value)
  })
  try {
    value.value = 1
    const first = nextTick()
    for (let i = 1; i <= 128; i++) {
      value.value = i
      flushSync()
    }
    value.value = 129
    const last = nextTick()
    expect(last).toBe(first)
    expect(jobs).toHaveLength(129)
    await last
    expect(jobs).toEqual(Array.from({ length: 130 }, (_, i) => i))
  } finally {
    stop()
  }
})

it('preserves microtask order and resolves nextTick registered inside a running job', async () => {
  const log: string[] = []
  let nested!: Promise<void>
  queueJob(() => {
    log.push('first')
    nested = nextTick()
    queueJob(() => log.push('second'))
  })
  queueMicrotask(() => log.push('peer'))
  const queued = nextTick()
  await queued
  expect(nested).toBe(queued)
  expect(log).toEqual(['first', 'second', 'peer'])
  expect(nextTick()).not.toBe(queued)
})

it('forwards aggregated async failures, drains later jobs and recovers after a failed sync commit', async () => {
  const listener = vi.fn()
  queueJob(() => {
    throw new Error('a')
  })
  queueJob(() => {
    throw new Error('b')
  })
  queueJob(listener)
  const failed = nextTick()
  expect(nextTick()).toBe(failed)
  await expect(failed).rejects.toMatchObject({ errors: [new Error('a'), new Error('b')] })
  expect(listener).toHaveBeenCalledOnce()
  queueJob(() => {
    throw new Error('sync')
  })
  expect(flushSync).toThrow('sync')
  queueJob(listener)
  await nextTick()
  expect(listener).toHaveBeenCalledTimes(2)
})

it('keeps each cleanup registration in a wide scope', () => {
  const clean = vi.fn()
  const stop = createRoot((dispose) => {
    for (let i = 0; i < 24; i++) onCleanup(clean)
    return dispose
  })
  stop()
  stop()
  expect(clean).toHaveBeenCalledTimes(24)
})

it('indexes on early removal without losing repeated cleanups or reverse order', () => {
  const scope = new Scope()
  const log: string[] = []
  const repeated = () => log.push('duplicate')
  const discarded = () => log.push('discarded')
  scope.add(() => log.push('first'))
  for (let i = 0; i < 23; i++) scope.add(repeated)
  scope.add(discarded)
  scope.delete(discarded)
  scope.add(repeated)
  scope.add(() => log.push('last'))
  scope.clear()
  scope.clear()
  expect(log).toEqual(['last', ...Array(24).fill('duplicate'), 'first'])
})

it('keeps surviving jobs when a wide set of live observers is pruned', () => {
  const v = signal(0)
  const log: number[] = []
  const dispose = createRoot((stop) => {
    const listeners = Array.from({ length: 64 }, (_, i) =>
      effect(() => {
        if (v.value) log.push(i)
      }),
    )
    v.value++
    for (let i = 0; i < 64; i += 2) listeners[i]()
    return stop
  })
  flushSync()
  expect(log).toEqual(Array.from({ length: 32 }, (_, i) => 2 * i + 1))
  dispose()
  v.value++
  flushSync()
  expect(log).toHaveLength(32)
})
