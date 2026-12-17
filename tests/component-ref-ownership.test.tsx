import { expect, it } from 'vitest'
import { For, mount, nextTick, onCleanup, signal } from 'bingox'
import { createRef, expose, type WithRef } from 'bingox/components'

type Handle = { id: number }

it.each(['callback', 'object'])(
  'restores the prior %s ref if a replacement fails',
  async (mode) => {
    const host = document.createElement('main')
    const ids = signal([1])
    const holder = createRef<Handle>()
    const calls: (number | null)[] = []
    const assign = (handle: Handle | null) => {
      calls.push(handle?.id ?? null)
      holder.current = handle
    }
    const ref = mode === 'callback' ? assign : holder
    const cleaned: number[] = []
    function Editor({ id }: WithRef<Handle> & Handle) {
      onCleanup(() => cleaned.push(id))
      expose({ id })
      if (id === 2) throw Error('Editor failed')
      return <div>{id}</div>
    }
    const dispose = mount(
      () => (
        <For each={ids.value} by={(id) => id}>
          {(id) => <Editor id={id()} ref={ref} />}
        </For>
      ),
      host,
    )
    try {
      const original = holder.current
      expect(original?.id).toBe(1)
      ids.value = [2]
      await expect(nextTick()).rejects.toThrow('Editor failed')
      expect(holder.current).toBe(original)
      expect(cleaned).toEqual([2])

      // A later duplicate rolls back two tentative rows in insertion order.
      ids.value = [3, 4, 4]
      await expect(nextTick()).rejects.toThrow('duplicate key')
      expect(holder.current).toBe(original)
      expect(cleaned).toEqual([2, 3, 4])
      if (mode === 'callback') expect(calls).toEqual([1, 2, 1, 3, 4, 1])

      ids.value = [1]
      await nextTick()
      expect(host.textContent).toBe('1')
      expect(holder.current).toBe(original)

      ids.value = [5]
      await nextTick()
      expect(host.textContent).toBe('5')
      expect(holder.current?.id).toBe(5)
    } finally {
      dispose()
    }
    expect(holder.current).toBeNull()
    expect(cleaned).toEqual([2, 3, 4, 1, 5])
    if (mode === 'callback') expect(calls).toEqual([1, 2, 1, 3, 4, 1, 5, null])
  },
)

it('keeps a shared handle when a keyed successor exposes the same object', async () => {
  const host = document.createElement('main')
  const ids = signal([1])
  const shared = { focus() {} }
  const ref = createRef<typeof shared>()
  function Editor({ id }: WithRef<typeof shared> & Handle) {
    expose(shared)
    return <div>{id}</div>
  }
  const dispose = mount(
    () => (
      <For each={ids.value} by={(id) => id}>
        {(id) => <Editor id={id()} ref={ref} />}
      </For>
    ),
    host,
  )
  try {
    expect(ref.current).toBe(shared)
    ids.value = [2]
    await nextTick()
    expect(host.textContent).toBe('2')
    expect(ref.current).toBe(shared)
  } finally {
    dispose()
  }
  expect(ref.current).toBeNull()
})

it('preserves a manual replacement when disposing an object ref', () => {
  const ref = createRef<Handle>()
  function Panel(_: WithRef<Handle>) {
    expose({ id: 1 })
    return <div />
  }
  const stop = mount(() => <Panel ref={ref} />, document.createElement('main'))
  const external = { id: 2 }
  ref.current = external
  stop()
  expect(ref.current).toBe(external)
})
