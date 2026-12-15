import { expect, it, vi } from 'vitest'
import { For, mount, nextTick, onCleanup, signal } from '@bingo/core'

it('uses the longest surviving subsequence after removals, then swaps only displaced nodes', async () => {
  const host = document.createElement('main')
  const keys = signal(Array.from({ length: 10 }, (_, i) => i))
  const stop = mount(
    () => (
      <ol>
        <For each={keys.value} by={(id) => id}>
          {(id, index) => <li>{id() + ':' + index()}</li>}
        </For>
      </ol>
    ),
    host,
  )
  const list = host.querySelector('ol')!
  const nodes = [...list.children]
  const insert = vi.spyOn(list, 'insertBefore')
  try {
    // Old positions 1, 2, 5 and 7 form the only longest increasing subsequence.
    keys.value = [8, 1, 2, 9, 5, 7, 22]
    await nextTick()
    expect(insert).toHaveBeenCalledTimes(3)
    expect([...list.children].map((node) => node.textContent)).toEqual(
      keys.value.map((id, i) => id + ':' + i),
    )
    keys.value.forEach((id, i) => {
      if (id < 10) expect(list.children[i]).toBe(nodes[id])
    })
    insert.mockClear()
    const added = list.lastElementChild
    keys.value = [22, 1, 2, 9, 5, 7, 8]
    await nextTick()
    expect(insert).toHaveBeenCalledTimes(2)
    expect(list.firstElementChild).toBe(added)
    expect(list.lastElementChild).toBe(nodes[8])
  } finally {
    insert.mockRestore()
    stop()
  }
})

it('refills a list of fragments at its original boundary after an empty pass', async () => {
  const host = document.createElement('main')
  const keys = signal<number[]>([])
  const stop = mount(
    () => (
      <section>
        <i>before</i>
        <For each={keys.value} by={(id) => id}>
          {(item) => (
            <>
              <b>{item()}</b>
              <em>!</em>
            </>
          )}
        </For>
        <i>after</i>
      </section>
    ),
    host,
  )
  try {
    for (const values of [[1, 2, 3], [3, 1, 2], [], [8, 9], [42, 9, 8]]) {
      keys.value = values
      await nextTick()
      expect(host.textContent).toBe('before' + values.map((id) => id + '!').join('') + 'after')
    }
  } finally {
    stop()
  }
})

it('promotes a partially matched dense list and rolls back a later duplicate', async () => {
  const symbol = Symbol('tail')
  const keys = signal<PropertyKey[]>([7, 8, 9, 10])
  const host = document.createElement('main')
  const stop = mount(
    () => (
      <ul>
        <For each={keys.value} by={(key) => key}>
          {(key, index) => <li>{index() + ':' + String(key())}</li>}
        </For>
      </ul>
    ),
    host,
  )
  try {
    const original = [...host.querySelectorAll('li')]
    keys.value = [8, 7, symbol, 8]
    await expect(nextTick()).rejects.toThrow(/duplicate/)
    expect([...host.querySelectorAll('li')]).toEqual(original)
    keys.value = [8, 7, symbol, '9']
    await nextTick()
    const after = [...host.querySelectorAll('li')]
    expect(after[0]).toBe(original[1])
    expect(after[1]).toBe(original[0])
    expect(after[3]).not.toBe(original[2])
    expect(after.map((el) => el.textContent)).toEqual(['0:8', '1:7', '2:Symbol(tail)', '3:9'])
  } finally {
    stop()
  }
})

it('rolls back a fresh string-keyed refill without losing its insertion point', async () => {
  const host = document.createElement('main')
  const rows = signal<string[]>([])
  const disposed: string[] = []
  const stop = mount(
    () => (
      <section>
        <i>before</i>
        <For each={rows.value} by={(key) => key}>
          {(item) => {
            const key = item()
            onCleanup(() => disposed.push(key))
            return <b>{key}</b>
          }}
        </For>
        <i>after</i>
      </section>
    ),
    host,
  )
  try {
    rows.value = ['x', 'y', 'x']
    await expect(nextTick()).rejects.toThrow(/duplicate/)
    expect(disposed).toEqual(['x', 'y'])
    expect(host.textContent).toBe('beforeafter')
    rows.value = ['y', 'z']
    await nextTick()
    expect(host.textContent).toBe('beforeyzafter')
    const [y, z] = host.querySelectorAll('b')
    rows.value = ['z', 'y']
    await nextTick()
    expect(host.textContent).toBe('beforezyafter')
    expect(host.querySelector('b')).toBe(z)
    expect(host.querySelector('b:last-of-type')).toBe(y)
  } finally {
    stop()
  }
  expect(disposed).toEqual(['x', 'y', 'y', 'z'])
})

it('patches a string-keyed row in place after a failed insertion without rescanning keys', async () => {
  const make = (id: string) => ({ id, label: signal(id) })
  const [a, b, c] = ['a', 'b', 'c'].map(make)
  const rows = signal([a, b])
  const key = vi.fn((row: typeof a) => row.id)
  const host = document.createElement('main')
  const stop = mount(
    () => (
      <ul>
        <For each={rows.value} by={key}>
          {(row) => <li>{row().label.value}</li>}
        </For>
      </ul>
    ),
    host,
  )
  try {
    const [first, second] = host.querySelectorAll('li')
    const text = first.firstChild
    rows.value = [b, c, make('c')]
    await expect(nextTick()).rejects.toThrow(/duplicate/)
    key.mockClear()
    a.label.value = 'A'
    c.label.value = 'C'
    await nextTick()
    expect(key).not.toHaveBeenCalled()
    expect(first.firstChild).toBe(text)
    expect(host.textContent).toBe('Ab')
    rows.value = [c, b, a]
    await nextTick()
    expect(host.textContent).toBe('CbA')
    expect(host.querySelectorAll('li')[1]).toBe(second)
    expect(host.querySelector('li:last-child')?.firstChild).toBe(text)
  } finally {
    stop()
  }
})

it('releases stale dependencies and patches only changed text after swapping projected rows', async () => {
  const make = (id: number) => ({
    id,
    expanded: signal(true),
    a: signal('a'),
    b: signal('b'),
    short: signal(String(id)),
  })
  const first = make(0)
  const second = make(1)
  const rows = signal([first, second])
  const key = vi.fn((row: typeof first) => row.id)
  const render = vi.fn((row: typeof first) =>
    row.expanded.value ? row.a.value + row.b.value : row.short.value,
  )
  const host = document.createElement('main')
  const stop = mount(
    () => (
      <ul>
        <For each={rows.value} by={key}>
          {(row) => <li>{render(row())}</li>}
        </For>
      </ul>
    ),
    host,
  )
  try {
    const [left, right] = host.querySelectorAll('li')
    const text = left.firstChild
    rows.value = [second, first]
    await nextTick()
    expect(host.querySelector('li')).toBe(right)
    key.mockClear()
    render.mockClear()
    first.a.value = 'X'
    first.expanded.value = false
    first.b.value = 'Y'
    await nextTick()
    expect(render).toHaveBeenCalledOnce()
    expect(left.textContent).toBe('0')
    first.a.value = 'A'
    first.b.value = 'B'
    await nextTick()
    expect(render).toHaveBeenCalledOnce()
    first.expanded.value = true
    await nextTick()
    expect(render).toHaveBeenCalledTimes(2)
    expect(left.firstChild).toBe(text)
    expect(host.textContent).toBe('abAB')
    expect(key).not.toHaveBeenCalled()
  } finally {
    stop()
  }
})
