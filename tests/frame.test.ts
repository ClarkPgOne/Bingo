import { afterEach, expect, it, vi } from 'vitest'
import { effect, flushSync, mount, nextTick, signal } from '@bingo/core'
import { scheduleFrames, type FrameTask } from '@bingo/core/frame'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

function clock() {
  let time = 0
  let id = 0
  const frames = new Map<number, FrameRequestCallback>()
  vi.spyOn(performance, 'now').mockImplementation(() => time)
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    frames.set(id, run)
    return id++
  })
  vi.stubGlobal('cancelAnimationFrame', (key: number) => frames.delete(key))
  return {
    frames,
    spend(ms: number) {
      time += ms
    },
    tick(timestamp: number, delay = 0) {
      time = timestamp + delay
      // New requests belong to the next frame. A sibling callback can cancel a pending one.
      for (const key of [...frames.keys()]) {
        const run = frames.get(key)
        frames.delete(key)
        run?.(timestamp)
      }
    },
  }
}

it('runs ordered slices at frame boundaries and flushes each slice synchronously', async () => {
  const time = clock()
  const count = signal(0)
  const seen: number[] = []
  const dispose = effect(() => {
    seen.push(count.value)
  })
  const task = scheduleFrames(5, (index) => {
    count.value = index + 1
    time.spend(2)
  })
  flushSync()
  await nextTick()
  expect(seen).toEqual([0])
  time.tick(10)
  expect(seen).toEqual([0, 2])
  time.tick(26)
  expect(seen).toEqual([0, 2, 4])
  time.tick(42)
  expect(seen).toEqual([0, 2, 4, 5])
  task.cancel()
  expect(await task.done).toBe('completed')
  expect(time.frames.size).toBe(0)
  dispose()
})

it('counts earlier frame work against the deadline and makes progress on a late frame', async () => {
  const time = clock()
  const indices: number[] = []
  const task = scheduleFrames(
    6,
    (i) => {
      indices.push(i)
      time.spend(1)
    },
    { budgetMs: 3 },
  )
  time.tick(16, 1)
  expect(indices).toEqual([0, 1])
  time.tick(32, 8)
  expect(indices).toEqual([0, 1, 2])
  time.tick(48)
  expect(indices).toEqual([0, 1, 2, 3, 4, 5])
  expect(await task.done).toBe('completed')
})

it('cancels even frame ID zero and ignores a stale callback after unmount', async () => {
  const time = clock()
  const work = vi.fn()
  let task!: FrameTask
  const unmount = mount(() => {
    task = scheduleFrames(10, work)
    return 'mounted'
  }, document.createElement('div'))
  const stale = time.frames.get(0)!
  unmount()
  task.cancel()
  expect(time.frames.size).toBe(0)
  stale(16)
  expect(work).not.toHaveBeenCalled()
  expect(await task.done).toBe('cancelled')
})

it('releases jobs when their owning effect reruns or stops', async () => {
  const time = clock()
  const source = signal('old')
  const seen: string[] = []
  const jobs: FrameTask[] = []
  const stop = effect(() => {
    const label = source.value
    jobs.push(
      scheduleFrames(3, () => {
        seen.push(label)
        time.spend(5)
      }),
    )
  })
  source.value = 'new'
  await nextTick()
  expect(await jobs[0].done).toBe('cancelled')
  time.tick(10)
  stop()
  expect(await jobs[1].done).toBe('cancelled')
  expect(seen).toEqual(['new'])
  expect(time.frames.size).toBe(0)
})

it('handles empty work and aborts before, during or between frames', async () => {
  const time = clock()
  const controller = new AbortController()
  const signal = controller.signal
  const seen: number[] = []
  const empty = scheduleFrames(0, vi.fn())
  expect(await empty.done).toBe('completed')
  expect(time.frames.size).toBe(0)
  const task = scheduleFrames(
    10,
    (i) => {
      seen.push(i)
      if (i === 2) controller.abort()
    },
    { signal },
  )
  time.tick(16)
  expect(seen).toEqual([0, 1, 2])
  expect(await task.done).toBe('cancelled')
  expect(await scheduleFrames(4, vi.fn(), { signal }).done).toBe('cancelled')
  const next = new AbortController()
  const later = scheduleFrames(10, () => time.spend(8), { signal: next.signal })
  time.tick(32)
  expect(time.frames.size).toBe(1)
  next.abort()
  expect(await later.done).toBe('cancelled')
  expect(time.frames.size).toBe(0)
})

it('cancels just one running task and releases the other task’s listener on success', async () => {
  const time = clock()
  const controller = new AbortController()
  const remove = vi.spyOn(controller.signal, 'removeEventListener')
  const seen: string[] = []
  const first = scheduleFrames(4, (i) => {
    seen.push('first ' + i)
    first.cancel()
    first.cancel()
  })
  const second = scheduleFrames(
    2,
    (i) => {
      seen.push('second ' + i)
    },
    { signal: controller.signal },
  )
  time.tick(8)
  expect(seen).toEqual(['first 0', 'second 0', 'second 1'])
  expect(await first.done).toBe('cancelled')
  expect(await second.done).toBe('completed')
  expect(remove).toHaveBeenCalledWith('abort', second.cancel)
  expect(time.frames.size).toBe(0)
})

it('flushes successful writes before rejecting and detaches the abort listener', async () => {
  const time = clock()
  const controller = new AbortController()
  const remove = vi.spyOn(controller.signal, 'removeEventListener')
  const source = signal(0)
  const seen: number[] = []
  const stop = effect(() => {
    seen.push(source.value)
  })
  const failure = new Error('work failed')
  const task = scheduleFrames(
    3,
    (i) => {
      if (i === 1) throw failure
      source.value++
    },
    { signal: controller.signal },
  )
  time.tick(16)
  expect(seen).toEqual([0, 1])
  await expect(task.done).rejects.toBe(failure)
  expect(remove).toHaveBeenCalledWith('abort', task.cancel)
  expect(time.frames.size).toBe(0)
  stop()
})

it('keeps both the work and flush errors and leaves the next job usable', async () => {
  const time = clock()
  const source = signal(false)
  const first = new Error('work')
  const second = new Error('flush')
  const stop = effect(() => {
    if (source.value) throw second
  })
  const task = scheduleFrames(1, () => {
    source.value = true
    throw first
  })
  time.tick(16)
  await expect(task.done).rejects.toMatchObject({ errors: [first, second] })
  stop()
  const next = scheduleFrames(1, vi.fn())
  time.tick(32)
  expect(await next.done).toBe('completed')
})

it('rejects invalid inputs, async work and unavailable frame scheduling', async () => {
  const time = clock()
  for (const count of [-1, 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1])
    expect(() => scheduleFrames(count, vi.fn())).toThrow(RangeError)
  for (const budgetMs of [0, -1, NaN, Infinity])
    expect(() => scheduleFrames(1, vi.fn(), { budgetMs })).toThrow(RangeError)
  expect(time.frames.size).toBe(0)
  const task = scheduleFrames(3, async () => {})
  time.tick(32)
  await expect(task.done).rejects.toThrow(/synchronous/)
  vi.stubGlobal('requestAnimationFrame', undefined)
  await expect(scheduleFrames(1, vi.fn()).done).rejects.toBeInstanceOf(TypeError)
})
