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

it('rechecks a single-source row getter without mutating unchanged text or retaining stale signals', async () => {
  const old = signal('same')
  const fresh = signal('same')
  let selected = old
  const read = vi.fn(() => selected)
  const rows = signal([
    {
      id: 'a',
      get label() {
        return read()
      },
    },
  ])
  const host = document.createElement('main')
  const stop = mount(
    () => (
      <ul>
        <For each={rows.value} by={(row) => row.id}>
          {(row) => <li>{row().label.value}</li>}
        </For>
      </ul>
    ),
    host,
  )
  const text = host.querySelector('li')!.firstChild!
  const mutations = vi.fn()
  const observer = new MutationObserver(mutations)
  observer.observe(text, { characterData: true })
  try {
    read.mockClear()
    selected = fresh
    old.value = 'trigger'
    await nextTick()
    expect(read).toHaveBeenCalledOnce()
    expect(text.textContent).toBe('same')
    expect(mutations).not.toHaveBeenCalled()
    old.value = 'ignored'
    await nextTick()
    expect(read).toHaveBeenCalledOnce()
    fresh.value = 'updated'
    await nextTick()
    expect(read).toHaveBeenCalledTimes(2)
    expect(text.textContent).toBe('updated')
    expect(host.querySelector('li')!.firstChild).toBe(text)
    expect(mutations).toHaveBeenCalledOnce()
  } finally {
    observer.disconnect()
    stop()
  }
  fresh.value = 'gone'
  await nextTick()
  expect(read).toHaveBeenCalledTimes(2)
})

it('updates growing and equal-length text without replacing the projected text node', async () => {
  const title = signal('ab')
  const items = [{ id: 1, title }]
  const host = document.createElement('div')
  const dispose = mount(
    () => (
      <ul>
        <For each={items} by={(row) => row.id}>
          {(row) => <li>{row().title.value}</li>}
        </For>
      </ul>
    ),
    host,
  )
  try {
    const node = host.querySelector('li')!.firstChild as Text
    for (const next of ['cd', '🟢', 'different', '', 'x', 'y']) {
      title.value = next
      await nextTick()
      expect(node.data).toBe(next)
      expect(host.querySelector('li')!.firstChild).toBe(node)
    }
  } finally {
    dispose()
  }
})

it('checks live text across mixed edit widths and external DOM changes', async () => {
  const first = signal('A')
  const second = signal('Y')
  const rows = [first, second]
  const host = document.createElement('div')
  const dispose = mount(
    () => (
      <ol>
        <For each={rows} by={(row) => (row === first ? 'a' : 'b')}>
          {(row) => <li>{row().value}</li>}
        </For>
      </ol>
    ),
    host,
  )
  const [a, b] = [...host.querySelectorAll('li')].map((li) => li.firstChild as Text)
  const changes = vi.fn()
  const observer = new MutationObserver(changes)
  observer.observe(host, { characterData: true, subtree: true })
  try {
    first.value = 'B'
    second.value = 'YY'
    await nextTick()
    expect([a.data, b.data]).toEqual(['B', 'YY'])
    // An external renderer has already installed the next values. One of
    // them differs in UTF-16 width from the last value observed by Bingo.
    a.data = '🟢'
    b.data = 'ZZ'
    observer.takeRecords()
    changes.mockClear()
    first.value = '🟢'
    second.value = 'ZZ'
    await nextTick()
    expect(changes).not.toHaveBeenCalled()
    a.data = 'xx'
    b.data = ''
    first.value = '🟡'
    second.value = 'Z'
    await nextTick()
    expect([a.data, b.data]).toEqual(['🟡', 'Z'])
    expect(host.querySelector('li')!.firstChild).toBe(a)
    expect(host.querySelector('li:last-child')!.firstChild).toBe(b)
  } finally {
    observer.disconnect()
    dispose()
  }
})

it('performs one live DOM read per edit in homogeneous text runs', async () => {
  const label = signal('A')
  const host = document.createElement('div')
  const dispose = mount(
    () => (
      <ul>
        <For each={[label]} by={() => 1}>
          {(row) => <li>{row().value}</li>}
        </For>
      </ul>
    ),
    host,
  )
  const node = host.querySelector('li')!.firstChild as Text
  const lengths = vi.spyOn(node, 'length', 'get')
  const contents = vi.spyOn(node, 'data', 'get')
  const edit = async (value: string) => {
    label.value = value
    await nextTick()
  }
  try {
    // Establish the current pattern independently of earlier roots or tests.
    await edit('B')
    lengths.mockClear()
    contents.mockClear()
    for (const next of ['C', 'D', 'E']) await edit(next)
    expect(contents).toHaveBeenCalledTimes(3)
    expect(lengths).not.toHaveBeenCalled()
    await edit('EE')
    lengths.mockClear()
    contents.mockClear()
    for (const next of ['EEE', 'EEEE', 'EEEEE']) await edit(next)
    expect(lengths).toHaveBeenCalledTimes(3)
    expect(contents).not.toHaveBeenCalled()
    expect(node.textContent).toBe('EEEEE')
  } finally {
    lengths.mockRestore()
    contents.mockRestore()
    dispose()
  }
})

it('keeps pending leaf edits on dense keys through sparse promotion and disposal', async () => {
  const make = (id: number) => ({ id, name: signal('a') })
  const original = Array.from({ length: 256 }, (_, i) => make(i + 17))
  const rows = signal(original)
  const host = document.createElement('main')
  const dispose = mount(
    () => (
      <ul>
        <For each={rows.value} by={(row) => row.id}>
          {(row) => <li>{row().name.value}</li>}
        </For>
      </ul>
    ),
    host,
  )
  try {
    const elements = [...host.querySelectorAll('li')]
    const texts = elements.map((el) => el.firstChild)
    rows.value = [make(400), ...original.slice(1).reverse()]
    for (const row of original) {
      row.name.value = 'b'
      row.name.value = 'c'
    }
    await nextTick()
    expect(elements[0].parentNode).toBeNull()
    expect(elements[0].textContent).toBe('a')
    expect(host.textContent).toBe('a' + 'c'.repeat(original.length - 1))
    const reordered = [...host.querySelectorAll('li')]
    for (let i = 1; i < original.length; i++) {
      const old = original.length - i
      expect(reordered[i]).toBe(elements[old])
      expect(reordered[i].firstChild).toBe(texts[old])
      original[i].name.value = 'pending'
    }
    dispose()
    await nextTick()
    expect(host.childNodes).toHaveLength(0)
    expect(elements.slice(1).every((el) => el.textContent === 'c')).toBe(true)
  } finally {
    dispose()
  }
})

it('keeps projected text regions live when a shared source loses sibling readers', async () => {
  const shared = signal<string | readonly string[]>('a')
  const rows = signal([1, 2, 3].map((id) => ({ id, shared })))
  const host = document.createElement('main')
  const dispose = mount(
    () => (
      <ol>
        <For each={rows.value} by={(row) => row.id}>
          {(row) => <li>{row().shared.value}</li>}
        </For>
      </ol>
    ),
    host,
  )
  const [first, middle, last] = [...host.querySelectorAll('li')]
  try {
    shared.value = ['b', 'c']
    await nextTick()
    expect(host.textContent).toBe('bcbcbc')
    const suffix = document.createTextNode('!')
    middle.appendChild(suffix)
    rows.value = [rows.value[1]]
    shared.value = 'de'
    await nextTick()
    expect([...host.querySelectorAll('li')]).toEqual([middle])
    expect([first.textContent, middle.textContent, last.textContent]).toEqual(['bc', 'de!', 'bc'])
    shared.value = 'fg'
    await nextTick()
    expect(middle.textContent).toBe('fg!')
    expect(middle.lastChild).toBe(suffix)
  } finally {
    dispose()
  }
  shared.value = 'hi'
  await nextTick()
  expect(middle.textContent).toBe('fg!')
})

it('retains empty projected text and inserts fresh ranges inside a refilled list', async () => {
  type Value = string | number | bigint | null | readonly string[]
  const make = (id: number, value: Value) => ({ id, label: signal<Value>(value) })
  const first = make(5, '')
  const second = make(6, ['A', 'B'])
  const rows = signal([first, second, make(7, null)])
  const host = document.createElement('main')
  const dispose = mount(
    () => (
      <section>
        <i>before</i>
        <For each={rows.value} by={(row) => row.id}>
          {(row) => <b class="label">{row().label.value}</b>}
        </For>
        <i>after</i>
      </section>
    ),
    host,
  )
  try {
    const [empty, range] = host.querySelectorAll('b.label')
    const text = empty.firstChild
    expect(text?.nodeType).toBe(Node.TEXT_NODE)
    expect(host.textContent).toBe('beforeABafter')
    first.label.value = 0
    second.label.value = 17n
    rows.value = [second, first]
    await nextTick()
    expect(host.textContent).toBe('before170after')
    expect(host.querySelector('b.label')).toBe(range)
    expect(empty.firstChild).toBe(text)
    rows.value = []
    await nextTick()
    rows.value = [make(20, 3n), make(21, ['C', 'D'])]
    await nextTick()
    expect(host.textContent).toBe('before3CDafter')
  } finally {
    dispose()
  }
})

it('distinguishes a same-length replacement with two displaced rows from a pure swap', async () => {
  const host = document.createElement('main')
  const ids = signal([0, 1, 2, 3])
  const dispose = mount(
    () => (
      <ol>
        <For each={ids.value} by={(id) => id}>
          {(id, index) => <li>{id() + ':' + index()}</li>}
        </For>
      </ol>
    ),
    host,
  )
  const list = host.querySelector('ol')!
  const [, one, two, three] = list.children
  const insert = vi.spyOn(list, 'insertBefore')
  try {
    // The retained rows are in order. Only the new row needs to be inserted.
    ids.value = [1, 2, 4, 3]
    await nextTick()
    expect(insert).toHaveBeenCalledTimes(1)
    const four = list.children[2]
    expect([...list.children]).toEqual([one, two, four, three])
    insert.mockClear()

    ids.value = [3, 2, 4, 1]
    await nextTick()
    expect(insert).toHaveBeenCalledTimes(2)
    const expected = [three, two, four, one]
    expected.forEach((node, i) => {
      expect(list.children[i]).toBe(node)
      expect(node.textContent).toBe(ids.value[i] + ':' + i)
    })
  } finally {
    insert.mockRestore()
    dispose()
  }
})

it('promotes negative dense keys once without aliasing fractions or numeric strings', async () => {
  const ids = signal<PropertyKey[]>([-2, -1, 0, 1])
  const by = vi.fn((id: PropertyKey) => id)
  const host = document.createElement('main')
  const dispose = mount(
    () => (
      <ol>
        <For each={ids.value} by={by}>
          {(id, index) => <li>{index() + ':' + String(id())}</li>}
        </For>
      </ol>
    ),
    host,
  )
  const list = host.querySelector('ol')!
  const [first, second, third, fourth] = list.children
  try {
    by.mockClear()
    ids.value = [1, -1, -0, -2]
    await nextTick()
    expect(by.mock.calls).toEqual(ids.value.map((id) => [id]))
    expect(list.children[2]).toBe(third)
    expect(list.lastElementChild).toBe(first)

    by.mockClear()
    ids.value = [1, -0.5, '0', 1]
    await expect(nextTick()).rejects.toThrow(/duplicate/)
    expect(by.mock.calls).toEqual(ids.value.map((id) => [id]))
    const old = [fourth, second, third, first]
    old.forEach((node, i) => expect(list.children[i]).toBe(node))

    by.mockClear()
    ids.value = [1, -0.5, '0', -1]
    await nextTick()
    expect(by.mock.calls).toEqual(ids.value.map((id) => [id]))
    expect(list.children[0]).toBe(fourth)
    expect(list.children[2]).not.toBe(third)
    expect(list.children[3]).toBe(second)
    expect([...list.children].map((row) => row.textContent)).toEqual([
      '0:1',
      '1:-0.5',
      '2:0',
      '3:-1',
    ])
  } finally {
    dispose()
  }
})

it('moves fragment rows inside live boundaries and updates stationary items during swaps', async () => {
  const rows = signal(['a', 'b', 'c', 'd'].map((id) => ({ id, label: id })))
  const host = document.createElement('main')
  const dispose = mount(
    () => (
      <section>
        <i>before</i>
        <For each={rows.value} by={(item) => item.id}>
          {(item, index) => (
            <>
              <b>{item().label}</b>
              <em>{index()}</em>
            </>
          )}
        </For>
        <i>after</i>
      </section>
    ),
    host,
  )
  try {
    const labels = [...host.querySelectorAll('b')]
    const positions = [...host.querySelectorAll('em')]
    for (const order of ['dbca', 'dcba', 'acbd', 'abcd']) {
      rows.value = [...order].map((id) => ({ id, label: id + order }))
      await nextTick()
      const nodes = [...host.querySelectorAll('b,em')]
      let text = 'before'
      rows.value.forEach(({ id, label }, index) => {
        const previous = 'abcd'.indexOf(id)
        expect(nodes[index * 2]).toBe(labels[previous])
        expect(nodes[index * 2 + 1]).toBe(positions[previous])
        text += label + index
      })
      expect(host.textContent).toBe(text + 'after')
    }
  } finally {
    dispose()
  }
})
