import { expect, it, vi } from 'vitest'
import { createRoot, effect, For, mount, nextTick, onCleanup, signal, type Child } from 'bingox'

it('cancels a child mount when its view synchronously closes the parent', async () => {
  const host = document.createElement('main')
  const value = signal('before')
  const read = vi.fn(() => value.value)
  const cleaned = vi.fn()
  const child = createRoot((stop) =>
    mount(() => {
      stop()
      onCleanup(cleaned)
      return read
    }, host),
  )
  expect(cleaned).toHaveBeenCalledOnce()
  expect(host.childNodes).toHaveLength(0)
  value.value = 'after'
  await nextTick()
  expect(read).not.toHaveBeenCalled()
  const replacement = mount(() => 'replacement', host)
  child()
  expect(cleaned).toHaveBeenCalledOnce()
  expect(host.textContent).toBe('replacement')
  replacement()
})

it('abandons staged output and skips sibling readers when an initial reader closes the root', () => {
  const host = document.createElement('main')
  const later = vi.fn(() => 'late')
  createRoot((stop) =>
    mount(
      () => [
        'staged',
        () => {
          stop()
          return 'detached'
        },
        later,
      ],
      host,
    ),
  )
  expect(later).not.toHaveBeenCalled()
  expect(host.childNodes).toHaveLength(0)
})

it('releases late subscriptions when setup exits but preserves detached roots', async () => {
  const value = signal(0)
  const child = vi.fn(() => value.value)
  const detached = vi.fn(() => value.value)
  const release = createRoot((stop) => {
    stop()
    effect(child)
    return createRoot((dispose) => {
      effect(detached)
      return dispose
    }, true)
  })
  try {
    const calls = child.mock.calls.length
    value.value++
    await nextTick()
    expect(child).toHaveBeenCalledTimes(calls)
    expect(detached).toHaveLastReturnedWith(1)
  } finally {
    release()
  }
})

it('reports setup and late cleanup failures together after synchronous disposal', () => {
  const setup = Error('setup')
  const cleanup = Error('cleanup')
  const run = () =>
    createRoot((stop) => {
      stop()
      onCleanup(() => {
        throw cleanup
      })
      throw setup
    })
  expect(run).toThrow(expect.objectContaining({ errors: [setup, cleanup] }))
})

it('abandons a nested first render after a ref disposes the root', async () => {
  const host = document.createElement('main')
  const open = signal(false)
  const cleaned = vi.fn()
  function Editor() {
    return () => {
      onCleanup(cleaned)
      return <div ref={() => dispose()}>new</div>
    }
  }
  const dispose = mount(() => () => (open.value ? <Editor /> : null), host)
  open.value = true
  await nextTick()
  expect(host.childNodes).toHaveLength(0)
  expect(cleaned).toHaveBeenCalledOnce()
  dispose()
  expect(cleaned).toHaveBeenCalledOnce()
})

it.each([2, 40])(
  'skips later readers when the first of %i siblings disposes the tree',
  async (length) => {
    const host = document.createElement('main')
    const open = signal(false)
    const later = vi.fn(() => 'late')
    function Editor(): Child {
      return [
        () => {
          dispose()
          return 'detached'
        },
        ...Array<() => string>(length - 1).fill(later),
      ]
    }
    const dispose = mount(() => () => (open.value ? <Editor /> : null), host)
    open.value = true
    await nextTick()
    expect(later).not.toHaveBeenCalled()
    expect(host.childNodes).toHaveLength(0)
    dispose()
  },
)

it('keeps both failures and rolls back a keyed setup before retrying', async () => {
  const host = document.createElement('main')
  const ids = signal([1])
  const setup = Error('setup')
  const cleanup = Error('cleanup')
  const cleaned: number[] = []
  function Editor({ id }: { id: number }) {
    onCleanup(() => cleaned.push(id))
    if (id === 2) {
      onCleanup(() => {
        throw cleanup
      })
      throw setup
    }
    return <div>{id}</div>
  }
  const dispose = mount(
    () => (
      <For each={ids.value} by={(id) => id}>
        {(id) => <Editor id={id()} />}
      </For>
    ),
    host,
  )
  try {
    ids.value = [2]
    const error = await nextTick().catch((error) => error)
    expect(error).toBeInstanceOf(AggregateError)
    expect(error.errors[0]).toBe(setup)
    expect(error.errors[1].errors).toEqual([cleanup])
    expect(host.textContent).toBe('1')
    expect(cleaned).toEqual([2])
    ids.value = [3]
    await nextTick()
    expect(host.textContent).toBe('3')
    expect(cleaned).toEqual([2, 1])
  } finally {
    dispose()
  }
  expect(cleaned).toEqual([2, 1, 3])
})

it.each(['root', 'effect'])('keeps the original %s failure alongside cleanup', (kind) => {
  const setup = Error('setup')
  const cleanup = Error('cleanup')
  const fail = () => {
    onCleanup(() => {
      throw cleanup
    })
    throw setup
  }
  const action = () => (kind === 'root' ? createRoot(fail) : effect(fail))
  expect(action).toThrow(expect.objectContaining({ errors: [setup, cleanup] }))
})
