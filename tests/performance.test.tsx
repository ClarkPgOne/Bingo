import { it, expect, vi } from 'vitest'
import { For, signal, effect, mount, nextTick, onCleanup, type Child } from '@bingo/core'
import { compile } from '@bingo/compiler'
import { queueJob, cancelJob } from '@bingo/scheduler'

it('folds only safe native rows, including aliased imports, into shared reads', () => {
  const header = "import {For as Rows} from '@bingo/core';"
  const source = (body: string) =>
    header + 'const View=()=> <ul><Rows each={data} by={x=>x.id}>{row=>' + body + '}</Rows></ul>'
  const fast = compile(source('<li class="cell">{row().name}</li>')).code
  expect(fast).toContain('listBlock as')
  expect(fast).toContain('row => row.name')
  const event = compile(source('<li onClick={()=>pick(row())}>{row().name}</li>')).code
  expect(event).toContain('pick(row())')
  expect(compile(source('<li>{helper(row)}</li>')).code).toContain('helper(row)')
  expect(compile(source('<li>{helper(()=>row())}</li>')).code).toContain('() => row()')
  expect(
    compile('function A(For){return <ul><For>{x=><b>{x()}</b>}</For></ul>}').code,
  ).not.toContain('listBlock as')
})

it('preserves keyed nodes and subscriptions when dense IDs become sparse or strings', async () => {
  const make = (id: number | string, name: string) => ({ id, label: signal(name) })
  const a = make(11, 'A'),
    b = make(12, 'B'),
    c = make(13, 'C')
  const values = signal([a, b, c])
  const host = document.createElement('div')
  const dispose = mount(
    () => (
      <ul>
        <For each={values.value} by={(x) => x.id}>
          {(item, i) => <li class="row">{i() + ':' + item().label.value}</li>}
        </For>
      </ul>
    ),
    host,
  )
  const [one, two, three] = host.querySelectorAll('li')
  values.value = [c, b, a]
  await nextTick()
  expect(host.textContent).toBe('0:C1:B2:A')
  expect(host.querySelectorAll('li')[0]).toBe(three)
  expect(one.className).toBe('row')
  const replacement = make(11, 'new')
  values.value = [make('12', 'string'), replacement, b, make(40000, 'sparse')]
  await nextTick()
  expect(host.querySelectorAll('li')[1]).toBe(one)
  expect(host.querySelectorAll('li')[2]).toBe(two)
  expect(host.textContent).toBe('0:string1:new2:B3:sparse')
  a.label.value = 'stale'
  replacement.label.value = 'live'
  await nextTick()
  expect(one.textContent).toBe('1:live')
  values.value = []
  await nextTick()
  expect(host.textContent).toBe('')
  values.value = [a, b]
  await nextTick()
  expect(host.textContent).toBe('0:stale1:B')
  dispose()
})

it('handles duplicate dense keys atomically and can continue after a failed pass', async () => {
  const ids = signal([2, 3, 4])
  const host = document.createElement('div')
  const stop = mount(
    () => (
      <main>
        <For each={ids.value} by={(v) => v}>
          {(v) => <span>{v()}</span>}
        </For>
      </main>
    ),
    host,
  )
  ids.value = [2, 3, 3]
  await expect(nextTick()).rejects.toThrow(/duplicate/)
  expect(host.textContent).toBe('234')
  ids.value = [4, 2, 3]
  await nextTick()
  expect(host.textContent).toBe('423')
  stop()
})

it('tracks old positions across shrinking lists and rolls back duplicate insertions', async () => {
  const ids = signal(Array.from({ length: 300 }, (_, i) => i - 10))
  const host = document.createElement('main')
  const stop = mount(
    () => (
      <ol>
        <For each={ids.value} by={(id) => id}>
          {(item, i) => <li>{i() + ':' + item()}</li>}
        </For>
      </ol>
    ),
    host,
  )
  try {
    const last = host.querySelector('li:last-child')!
    // The old index can exceed the length of the next list, even after
    // migration from sequential keys to a map.
    ids.value = [289, 900, 289]
    await expect(nextTick()).rejects.toThrow(/duplicate/)
    expect(host.querySelectorAll('li')).toHaveLength(300)
    ids.value = [900, 289, 900]
    await expect(nextTick()).rejects.toThrow(/duplicate/)
    ids.value = [289, 900]
    await nextTick()
    expect(host.querySelector('li')).toBe(last)
    expect(last.textContent).toBe('0:289')
    expect(host.querySelector('li:last-child')!.textContent).toBe('1:900')
    expect(host.querySelectorAll('li')).toHaveLength(2)
  } finally {
    stop()
  }
})

it('finishes a shrinking pass when a removed row throws during cleanup', async () => {
  const ids = signal([1, 2, 3, 4])
  const host = document.createElement('main')
  const cleaned: number[] = []
  const stop = mount(
    () => (
      <ol>
        <For each={ids.value} by={(id) => id}>
          {(item) => {
            const id = item()
            onCleanup(() => {
              cleaned.push(id)
              if (id === 1) throw new Error('teardown')
            })
            return <li>{id}</li>
          }}
        </For>
      </ol>
    ),
    host,
  )
  try {
    const last = host.querySelector('li:last-child')
    ids.value = [4, 3]
    await expect(nextTick()).rejects.toThrow('teardown')
    expect(cleaned).toEqual([1, 2])
    expect(host.textContent).toBe('43')
    ids.value = [3, 5, 4]
    await nextTick()
    expect(host.textContent).toBe('354')
    expect(host.querySelector('li:last-child')).toBe(last)
  } finally {
    stop()
  }
})

it('removes every tentative key when the first rollback cleanup throws', async () => {
  const ids = signal([1])
  const host = document.createElement('main')
  const cleaned: number[] = []
  const stop = mount(
    () => (
      <ol>
        <For each={ids.value} by={(id) => id}>
          {(item) => {
            const id = item()
            onCleanup(() => {
              cleaned.push(id)
              if (id === 2) throw new Error('rollback')
            })
            return <li>{id}</li>
          }}
        </For>
      </ol>
    ),
    host,
  )
  try {
    ids.value = [2, 3, 2]
    await expect(nextTick()).rejects.toMatchObject({
      errors: [
        expect.objectContaining({ message: expect.stringContaining('duplicate') }),
        new Error('rollback'),
      ],
    })
    expect(cleaned).toEqual([2, 3])
    expect(host.textContent).toBe('1')
    ids.value = [3]
    await nextTick()
    expect(host.textContent).toBe('3')
  } finally {
    stop()
  }
})

it('allows a projected slot to change between text, empty, elements and arrays', async () => {
  const content = signal<Child>('text')
  const host = document.createElement('div')
  const stop = mount(
    () => (
      <div>
        <For each={[content]} by={() => 1}>
          {(v) => <span>{v().value}</span>}
        </For>
      </div>
    ),
    host,
  )
  const el = host.querySelector('span')
  const child = document.createElement('em')
  child.textContent = 'node'
  content.value = null
  await nextTick()
  expect(host.textContent).toBe('')
  content.value = [child, 2]
  await nextTick()
  expect(host.textContent).toBe('node2')
  content.value = 'done'
  await nextTick()
  expect(host.querySelector('span')).toBe(el)
  expect(host.textContent).toBe('done')
  stop()
})

it('uses ordinary row scopes for events and fragments and removes stale listeners', async () => {
  const items = signal([1, 2, 3])
  const click = vi.fn()
  const host = document.createElement('div')
  const stop = mount(
    () => (
      <div>
        left
        <For each={items.value} by={(id) => id}>
          {(item, index) => (
            <>
              <button onClick={() => click(item(), index())}>{item()}</button>
              <b>!</b>
            </>
          )}
        </For>
        right
      </div>
    ),
    host,
  )
  const [a, b, c] = host.querySelectorAll('button')
  items.value = [3, 2, 5]
  await nextTick()
  expect(host.textContent).toBe('left3!2!5!right')
  a.click()
  b.click()
  c.click()
  expect(click.mock.calls).toEqual([
    [2, 1],
    [3, 0],
  ])
  stop()
  b.click()
  expect(click).toHaveBeenCalledTimes(2)
})

it('drops stale dependencies when a binding goes from many to one, then grows again', async () => {
  const all = signal(true)
  const cells = Array.from({ length: 5 }, () => signal(1))
  const listener = vi.fn()
  const dispose = effect(() => {
    listener(all.value ? cells.reduce((sum, cell) => sum + cell.value, 0) : 0)
  })
  all.value = false
  await nextTick()
  for (const cell of cells) cell.value++
  await nextTick()
  expect(listener.mock.calls).toEqual([[5], [0]])
  all.value = true
  await nextTick()
  expect(listener).toHaveBeenLastCalledWith(10)
  dispose()
})

it('cancels work for removed rows and disposes effects registered by projected expressions', async () => {
  const input = signal(1),
    present = signal(true)
  const cleaned = vi.fn()
  const read = vi.fn(() => {
    onCleanup(cleaned)
    return input.value
  })
  const host = document.createElement('div')
  const stop = mount(
    () => (
      <div>
        <For each={present.value ? [0] : []} by={(v) => v}>
          {(v) => <b>{read() + v()}</b>}
        </For>
      </div>
    ),
    host,
  )
  present.value = false
  input.value++
  await nextTick()
  expect(read).toHaveBeenCalledOnce()
  expect(cleaned).toHaveBeenCalledOnce()
  stop()
})

it('cancels, requeues and deduplicates callbacks and object jobs in FIFO order', async () => {
  const seen: number[] = []
  const a = () => seen.push(1),
    b = {
      run() {
        seen.push(2)
      },
    }
  queueJob(a)
  queueJob(b)
  cancelJob(a)
  queueJob(a)
  queueJob(b)
  await nextTick()
  expect(seen).toEqual([2, 1])
  queueJob(b)
  cancelJob(b)
  queueJob(a)
  queueJob(b)
  await nextTick()
  expect(seen).toEqual([2, 1, 1, 2])
})

it('preserves inline whitespace, props and siblings beside a list', async () => {
  const rows = signal(['A', 'B'])
  const host = document.createElement('div')
  const stop = mount(
    () => (
      <div>
        <i>start</i>
        <For each={rows.value} by={(v) => v}>
          {(v) => <span> {v()} </span>}
        </For>
        <i>end</i>
      </div>
    ),
    host,
  )
  expect(host.textContent).toBe('start A  B end')
  rows.value = []
  await nextTick()
  rows.value = ['C']
  await nextTick()
  expect(host.textContent).toBe('start C end')
  stop()
})

it('disposes previous and failing rows on interrupted construction', async () => {
  const cleaned = vi.fn()
  const source = signal(0)
  const read = vi.fn((i: number) => {
    onCleanup(cleaned)
    if (i === 2) throw Error('failed render')
    return i + source.value
  })
  const host = document.createElement('div')
  expect(() =>
    mount(
      () => (
        <ul>
          <For each={[1, 2, 3]} by={(i) => i}>
            {(i) => <li>{read(i())}</li>}
          </For>
        </ul>
      ),
      host,
    ),
  ).toThrow('failed render')
  expect(cleaned).toHaveBeenCalledTimes(2)
  source.value++
  await nextTick()
  expect(read).toHaveBeenCalledTimes(2)
  expect(host.childNodes).toHaveLength(0)
})
