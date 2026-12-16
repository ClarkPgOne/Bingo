import { expect, it, vi } from 'vitest'
import { computed, createRoot, effect, lazy, mount, nextTick, onCleanup, signal } from 'bingox'
import { createContext } from 'bingox/components'
import { ErrorBoundary } from 'bingox/errors'

it('disposes failed setup immediately and accepts retries only from the current fallback', async () => {
  const host = document.createElement('main')
  const clean = vi.fn()
  const retries: (() => void)[] = []
  let attempts = 0
  function Page() {
    onCleanup(clean)
    if (++attempts < 3) throw new Error('load ' + attempts)
    return <strong>ready</strong>
  }
  const stop = mount(
    () => (
      <ErrorBoundary
        fallback={(error, retry) => {
          retries.push(retry)
          return <button onClick={retry}>{String(error)}</button>
        }}
      >
        <Page />
      </ErrorBoundary>
    ),
    host,
  )
  expect(host.textContent).toBe('Error: load 1')
  expect(clean).toHaveBeenCalledTimes(1)
  host.querySelector('button')!.click()
  await nextTick()
  expect(host.textContent).toBe('Error: load 2')
  retries[0]()
  await nextTick()
  expect(attempts).toBe(2)
  host.querySelector('button')!.click()
  await nextTick()
  expect(host.textContent).toBe('ready')
  expect(clean).toHaveBeenCalledTimes(2)
  stop()
  expect(clean).toHaveBeenCalledTimes(3)
})

it('contains scheduled failures, keeps siblings live and cleans up both branches', async () => {
  const host = document.createElement('main')
  const n = signal(1)
  const log: number[] = []
  const clean = vi.fn()
  const cleanFallback = vi.fn()
  function Page() {
    onCleanup(clean)
    effect(() => log.push(n.value))
    const total = computed(() => {
      if (n.value === 2) throw Error('broken')
      return n.value * 2
    })
    return <span>{total.value}</span>
  }
  const stop = mount(
    () => (
      <div>
        <ErrorBoundary
          fallback={(error, retry) => {
            onCleanup(cleanFallback)
            return <button onClick={retry}>{String(error)}</button>
          }}
        >
          <Page />
        </ErrorBoundary>
        <output>{n.value}</output>
      </div>
    ),
    host,
  )
  expect(host.textContent).toBe('21')
  n.value = 2
  await nextTick()
  expect(host.textContent).toBe('Error: broken2')
  expect(clean).toHaveBeenCalledOnce()
  n.value = 3
  await nextTick()
  expect(host.textContent).toBe('Error: broken3')
  expect(log).toEqual([1, 2])
  host.querySelector('button')!.click()
  await nextTick()
  expect(cleanFallback).toHaveBeenCalledOnce()
  expect(host.textContent).toBe('63')
  expect(log).toEqual([1, 2, 3])
  stop()
  expect(clean).toHaveBeenCalledTimes(2)
})

it('keeps fallback failures outside the protected branch so an outer boundary handles them', async () => {
  const host = document.createElement('main')
  const value = signal(false)
  const inner = vi.fn(() => {
    throw Error('fallback failed')
  })
  function Broken() {
    effect(() => {
      if (value.value) throw Error('effect failed')
    })
    return <strong>ok</strong>
  }
  const stop = mount(
    () => (
      <ErrorBoundary fallback={(e) => String(e)}>
        <ErrorBoundary fallback={inner}>
          <Broken />
        </ErrorBoundary>
      </ErrorBoundary>
    ),
    host,
  )
  value.value = true
  await nextTick()
  expect(host.textContent).toBe('Error: fallback failed')
  expect(inner).toHaveBeenCalledOnce()
  stop()
})

it('lets application code handle its own computed exceptions', async () => {
  const host = document.createElement('main')
  const input = signal('1')
  const fallback = vi.fn(() => 'unexpected')
  function Page() {
    const result = computed(() => JSON.parse(input.value))
    return (
      <output>
        {() => {
          try {
            return result.value
          } catch {
            return 'editing'
          }
        }}
      </output>
    )
  }
  const stop = mount(
    () => (
      <ErrorBoundary fallback={fallback}>
        <Page />
      </ErrorBoundary>
    ),
    host,
  )
  input.value = '{'
  await nextTick()
  expect(host.textContent).toBe('editing')
  input.value = '2'
  await nextTick()
  expect(host.textContent).toBe('2')
  expect(fallback).not.toHaveBeenCalled()
  stop()
})

it('preserves context and ownership for a lazy child mounted under a nested provider', async () => {
  const host = document.createElement('main')
  const token = createContext('default')
  const bad = signal(false)
  const lazyClean = vi.fn()
  function Loaded() {
    const label = token.use()
    onCleanup(lazyClean)
    effect(() => {
      if (bad.value) throw Error('later')
    })
    return <strong>{label}</strong>
  }
  const Lazy = lazy(async () => ({ default: Loaded }), { fallback: () => 'pending' })
  function Provide() {
    token.provide('nested')
    return <Lazy />
  }
  function Shell() {
    token.provide('outside')
    return (
      <ErrorBoundary fallback={() => token.use()}>
        <Provide />
      </ErrorBoundary>
    )
  }
  const stop = mount(Shell, host)
  expect(host.textContent).toBe('pending')
  await vi.waitFor(() => expect(host.textContent).toBe('nested'))
  bad.value = true
  await nextTick()
  expect(host.textContent).toBe('outside')
  expect(lazyClean).toHaveBeenCalledOnce()
  stop()
})

it('does not intercept unrelated failures or keep a stale retry active after disposal', async () => {
  const host = document.createElement('main')
  const n = signal(1)
  const attempts = vi.fn(() => {
    throw undefined
  })
  let stale!: () => void
  function Broken() {
    return attempts()
  }
  const stop = mount(
    () => (
      <ErrorBoundary
        fallback={(_, retry) => {
          stale = retry
          return 'failed'
        }}
      >
        <Broken />
      </ErrorBoundary>
    ),
    host,
  )
  expect(host.textContent).toBe('failed')
  const stopEffect = effect(() => {
    if (n.value > 1) throw Error('outside')
  })
  n.value++
  await expect(nextTick()).rejects.toThrow('outside')
  stopEffect()
  stop()
  stale()
  await nextTick()
  expect(attempts).toHaveBeenCalledOnce()
  expect(host.textContent).toBe('')
})

it('reports only the first failed job in a branch while preserving uncaught errors elsewhere', async () => {
  const host = document.createElement('main')
  const bad = signal(false)
  const errors: unknown[] = []
  function First() {
    effect(() => {
      if (bad.value) throw 'first'
    })
    effect(() => {
      if (bad.value) throw 'second'
    })
    return <span>ok</span>
  }
  const dispose = mount(
    () => (
      <div>
        <ErrorBoundary
          fallback={(e) => {
            errors.push(e)
            return 'unavailable'
          }}
        >
          <First />
        </ErrorBoundary>
      </div>
    ),
    host,
  )
  const other = effect(() => {
    if (bad.value) throw Error('other branch')
  })
  try {
    bad.value = true
    await expect(nextTick()).rejects.toThrow('other branch')
    expect(errors).toEqual(['first'])
    expect(host.textContent).toBe('unavailable')
  } finally {
    other()
    dispose()
  }
})

it('releases a detached observer from its boundary when the parent unmounts', async () => {
  const host = document.createElement('main')
  const message = createContext('outside')
  const bad = signal(false)
  const fallback = vi.fn(() => 'failed')
  let release!: () => void
  function View() {
    // A provider copies the boundary handler into a separate context frame.
    message.provide('detached')
    createRoot((stop) => {
      release = stop
      effect(() => {
        if (bad.value) throw Error(message.use())
      })
    }, true)
    return <p>ready</p>
  }

  const stop = mount(
    () => (
      <ErrorBoundary fallback={fallback}>
        <View />
      </ErrorBoundary>
    ),
    host,
  )
  try {
    expect(host.textContent).toBe('ready')
    bad.value = true
    stop()
    await expect(nextTick()).rejects.toThrow('detached')
    expect(fallback).not.toHaveBeenCalled()
    expect(host.textContent).toBe('')
  } finally {
    release()
    stop()
  }
})

it('separates errors from a failed setup and its replacement inside nested boundaries', async () => {
  const host = document.createElement('main')
  const stale = signal(false)
  const current = signal(false)
  const outer = vi.fn(() => 'outer')
  let release: (() => void) | undefined
  function View() {
    if (!release) {
      createRoot((stop) => {
        release = stop
        effect(() => {
          if (stale.value) throw Error('previous')
        })
      }, true)
      throw Error('setup')
    }
    effect(() => {
      if (current.value) throw Error('current')
    })
    return <p>ready</p>
  }
  const stop = mount(
    () => (
      <ErrorBoundary fallback={outer}>
        <ErrorBoundary
          fallback={(error, retry) => <button onClick={retry}>{String(error)}</button>}
        >
          <View />
        </ErrorBoundary>
      </ErrorBoundary>
    ),
    host,
  )
  try {
    expect(host.textContent).toBe('Error: setup')
    host.querySelector('button')!.click()
    await nextTick()
    expect(host.textContent).toBe('ready')
    stale.value = true
    current.value = true
    await expect(nextTick()).rejects.toThrow('previous')
    expect(host.textContent).toBe('Error: current')
    expect(outer).not.toHaveBeenCalled()
  } finally {
    release?.()
    stop()
  }
})

it('stops catching detached failures as soon as the fallback replaces the child', async () => {
  const host = document.createElement('main')
  const attempt = signal(0)
  let release!: () => void
  function View() {
    createRoot((stop) => {
      release = stop
      effect(() => {
        if (attempt.value) throw Error('attempt ' + attempt.value)
      })
    }, true)
    return <p>ready</p>
  }
  const stop = mount(
    () => (
      <ErrorBoundary fallback={String}>
        <View />
      </ErrorBoundary>
    ),
    host,
  )
  try {
    attempt.value = 1
    await nextTick()
    expect(host.textContent).toBe('Error: attempt 1')
    attempt.value = 2
    await expect(nextTick()).rejects.toThrow('attempt 2')
    expect(host.textContent).toBe('Error: attempt 1')
  } finally {
    release()
    stop()
  }
})
