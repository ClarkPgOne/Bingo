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

it('keeps each cleanup registration after promotion to a set', () => {
  const clean = vi.fn()
  const stop = createRoot((dispose) => {
    for (let i = 0; i < 24; i++) onCleanup(clean)
    return dispose
  })
  stop()
  stop()
  expect(clean).toHaveBeenCalledTimes(24)
})

it('keeps repeated low-level cleanup registrations on either side of set promotion', () => {
  const scope = new Scope()
  const fn = vi.fn()
  for (let i = 0; i < 12; i++) scope.add(fn)
  scope.clear()
  scope.clear()
  expect(fn).toHaveBeenCalledTimes(12)
})
