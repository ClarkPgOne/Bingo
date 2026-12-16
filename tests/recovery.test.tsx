import { expect, it, vi } from 'vitest'
import { computed, createRoot, effect, mount, nextTick, onCleanup, signal } from 'bingox'

it('retries a failed calculation when its input changes after a handled render error', async () => {
  const input = signal('1')
  function App() {
    const parsed = computed(() => JSON.parse(input.value) as number)
    function label() {
      try {
        return String(parsed.value)
      } catch {
        return 'invalid'
      }
    }
    return <output>{label()}</output>
  }

  const host = document.createElement('main')
  const dispose = mount(App, host)
  try {
    expect(host.textContent).toBe('1')
    input.value = '{'
    await nextTick()
    expect(host.textContent).toBe('invalid')
    input.value = '2'
    await nextTick()
    expect(host.textContent).toBe('2')
  } finally {
    dispose()
  }
})

it('retries nested calculations after rejected flushes without retaining obsolete inputs', async () => {
  const enabled = signal(false)
  const old = signal(1)
  const current = signal(0)
  const cleanup = vi.fn()
  const reads = vi.fn(() => {
    onCleanup(cleanup)
    if (!enabled.value) return old.value
    if (!current.value) throw new Error('not ready')
    return current.value
  })
  const seen: number[] = []
  const dispose = createRoot((stop) => {
    const item = computed(reads)
    const double = computed(() => item.value * 2)
    effect(() => {
      seen.push(double.value)
    })
    return stop
  })
  try {
    enabled.value = true
    await expect(nextTick()).rejects.toThrow('not ready')
    old.value++
    await nextTick()
    expect(reads).toHaveBeenCalledTimes(2)
    expect(cleanup).toHaveBeenCalledOnce()
    current.value = 2
    current.value = 3
    await nextTick()
    expect(seen).toEqual([2, 6])
    expect(cleanup).toHaveBeenCalledTimes(2)
  } finally {
    dispose()
  }
  expect(cleanup).toHaveBeenCalledTimes(3)
  current.value++
  await nextTick()
  expect(reads).toHaveBeenCalledTimes(3)
})

it('recovers after a first read fails inside a handler and detaches when disposed while failed', async () => {
  const pending = signal(true)
  const reads = vi.fn(() => {
    if (pending.value) throw new Error('loading')
    return 'ready'
  })
  const seen: string[] = []
  const dispose = createRoot((stop) => {
    const view = computed(reads)
    effect(() => {
      try {
        seen.push(view.value)
      } catch {
        seen.push('waiting')
      }
    })
    return stop
  })
  pending.value = false
  await nextTick()
  pending.value = true
  await nextTick()
  dispose()
  pending.value = false
  await nextTick()
  expect(seen).toEqual(['waiting', 'ready', 'waiting'])
  expect(reads).toHaveBeenCalledTimes(3)
})
