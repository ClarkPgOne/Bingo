import { expect, it, vi } from 'vitest'
import { createRoot, effect, For, mount, nextTick, onCleanup, signal, type Child } from 'bingox'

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
