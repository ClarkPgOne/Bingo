'use bingo'

import { expect, it, vi } from 'vitest'
import { compile } from '@bingo/compiler'
import { mount, nextTick } from '@bingo/core'

it('keeps keyed rows, fresh values, event indices and two-way inputs together', async () => {
  const host = document.createElement('main')
  const record = vi.fn()
  const change = vi.fn()
  function Cart() {
    let rows = [
      { id: 1, name: 'A', quantity: 1 },
      { id: 2, name: 'B', quantity: 2 },
    ]
    return (
      <section>
        <button id="reverse" onClick={() => rows.reverse()}>
          Reverse
        </button>
        <button id="replace" onClick={() => (rows = [{ id: 2, name: 'New B', quantity: 5 }])}>
          Replace
        </button>
        {rows.map((item, index) => (
          <div key={item.id} data-index={index}>
            <input type="number" bind:value={item.quantity} />
            <span>
              {item.name} {item.quantity}
            </span>
            <button
              onClick={() => {
                record({ item, index })
                change([10].map((index) => index + item.quantity))
              }}
            >
              Pick
            </button>
          </div>
        ))}
      </section>
    )
  }
  const dispose = mount(Cart, host)
  const [first, second] = host.querySelectorAll('div')
  const input = second.querySelector('input')!
  const pick = second.querySelector('button')!
  const discarded = first.querySelector('button')!
  expect(second.hasAttribute('key')).toBe(false)
  expect(second.dataset.index).toBe('1')
  host.querySelector<HTMLButtonElement>('#reverse')!.click()
  await nextTick()
  expect(host.querySelector('div')).toBe(second)
  expect(second.dataset.index).toBe('0')
  expect(first.dataset.index).toBe('1')
  host.querySelector<HTMLButtonElement>('#replace')!.click()
  await nextTick()
  expect(host.querySelectorAll('div')).toHaveLength(1)
  expect(host.querySelector('input')).toBe(input)
  expect(input.value).toBe('5')
  expect(second.querySelector('span')!.textContent).toBe('New B 5')
  input.value = '7'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  await nextTick()
  expect(second.querySelector('span')!.textContent).toBe('New B 7')
  pick.click()
  expect(record).toHaveBeenCalledWith({ item: { id: 2, name: 'New B', quantity: 7 }, index: 0 })
  expect(change).toHaveBeenCalledWith([17])
  discarded.click()
  dispose()
  pick.click()
  expect(record).toHaveBeenCalledTimes(1)
  expect(host.hasChildNodes()).toBe(false)
})

it('shares the For projection path and keeps a local For binding intact', async () => {
  const host = document.createElement('main')
  function For() {
    return <b>Local</b>
  }
  function Page() {
    const rows = [{ id: 'a' }, { id: 'b' }]
    return (
      <main>
        <For />
        <button onClick={() => rows.reverse()}>Reverse</button>
        <ul>
          {rows.map((row, i) => (
            <li key={row.id}>{i + row.id}</li>
          ))}
        </ul>
      </main>
    )
  }
  const dispose = mount(Page, host)
  const [a, b] = host.querySelectorAll('li')
  expect(host.querySelector('b')!.textContent).toBe('Local')
  host.querySelector('button')!.click()
  await nextTick()
  expect(host.querySelector('li')).toBe(b)
  expect(a.textContent).toBe('1a')
  expect(b.textContent).toBe('0b')
  dispose()
})

it('validates duplicate keys and preserves existing nodes after an invalid update', async () => {
  const host = document.createElement('main')
  function Page() {
    let rows = [1, 2]
    return (
      <main>
        <button onClick={() => (rows = [2, 2])}>Duplicate</button>
        <button onClick={() => (rows = [2, 1])}>Restore</button>
        {rows.map((row) => (
          <b key={row}>{row}</b>
        ))}
      </main>
    )
  }
  const dispose = mount(Page, host)
  const first = host.querySelector('b')
  const [duplicate, restore] = host.querySelectorAll('button')
  duplicate.click()
  await expect(nextTick()).rejects.toThrow(/duplicate key/)
  expect(host.querySelector('b')).toBe(first)
  restore.click()
  await nextTick()
  expect(host.querySelectorAll('b')[1]).toBe(first)
  dispose()
})

it('only converts opted-in array maps with a supported callback and stable item key', () => {
  const view = (expr: string) => 'function List(xs) { return <ul>{' + expr + '}</ul> }'
  const good = 'xs.map((row, i) => <li key={row.id}>{i + row.name}</li>)'
  const enabled = "'use bingo'; "
  const code = compile(enabled + view(good)).code
  expect(code).toContain('listBlock as')
  expect(code).toContain('row => row.id')
  expect(code).toContain('i + row.name')
  expect(code).not.toContain('"key"')
  const portable = compile(enabled + view(good), { runtime: 'custom-runtime' }).code
  expect(portable).toContain('custom-runtime')
  expect(portable).not.toContain('@bingo/core')
  expect(portable).not.toContain('BingoFor')
  expect(compile(view(good)).code).not.toContain('listBlock as')
  expect(compile(enabled + view(good.replace('xs.map', '[{id:1}].map'))).code).toContain(
    'listBlock as',
  )
  for (const expr of [
    good.replace('key={row.id}', ''),
    good.replace('key={row.id}', 'key={i}'),
    good.replace('key={row.id}', 'key={getKey(row)}'),
    good.replace('key={row.id}', 'key={row.id} key={row.name}'),
    good.replace('(row, i)', '(row, i, array)'),
    good.replace('i + row.name', 'i++ + row.name'),
    good.replace('xs.map', 'xs.flatMap'),
    good.replace('xs.map', 'xs?.map'),
    good.replace('xs.map', '({ map: custom }).map'),
    good.replace('xs.map', '[,1].map'),
    good.replace('=> <li', '=> { return <li').replace('</li>', '</li> }'),
    'xs.map(({id}) => <li key={id}>{id}</li>)',
    'xs.map(row => <Row key={row.id} item={row}/>)',
    'xs.map(Row => <li key={Row.id}><Row /></li>)',
    'xs.map(row => <li key={row.id}><row.View /></li>)',
  ])
    expect(compile(enabled + view(expr)).code, expr).not.toContain('listBlock as')
  for (const source of [
    view(good).replace('<ul>', '<svg><g>').replace('</ul>', '</g></svg>'),
    view(good).replace('<ul>', '<Box>').replace('</ul>', '</Box>'),
    view(good).replace('List(xs) {', 'List() { const xs = {map: custom};'),
    view(good).replace('i + row.name', 'eval("row")'),
  ])
    expect(compile(enabled + source).code, source).not.toContain('listBlock as')
})

it('retains a filtered member row when its position or a nested field changes', async () => {
  function View() {
    const state = {
      items: [
        { id: 1, active: true },
        { id: 2, active: true },
      ],
    }
    return (
      <section>
        <button onClick={() => (state.items[0].active = false)}>Filter</button>
        {state.items
          .filter((item) => item.active)
          .map((item, index) => (
            <span key={item.id}>{item.id + ':' + index}</span>
          ))}
      </section>
    )
  }
  const host = document.createElement('main')
  const dispose = mount(View, host)
  const second = host.querySelectorAll('span')[1]
  expect(second.textContent).toBe('2:1')
  host.querySelector('button')!.click()
  await nextTick()
  expect(host.querySelectorAll('span')).toHaveLength(1)
  expect(host.querySelector('span')).toBe(second)
  expect(second.textContent).toBe('2:0')
  dispose()
})

it('keeps nested map bindings separate when row names are reused', async () => {
  function Page() {
    let rows = [{ id: 1, text: 'old', parts: [{ id: 2, text: 'part' }] }]
    return (
      <section>
        <button
          onClick={() => (rows = [{ id: 1, text: 'new', parts: [{ id: 2, text: 'updated' }] }])}
        >
          Replace
        </button>
        {rows.map((row) => (
          <div key={row.id}>
            <strong>{row.text}</strong>
            {row.parts.map((row) => (
              <i key={row.id}>{row.text}</i>
            ))}
          </div>
        ))}
      </section>
    )
  }
  const host = document.createElement('main')
  const dispose = mount(Page, host)
  const outer = host.querySelector('div')
  const inner = host.querySelector('i')
  expect(outer!.textContent).toBe('oldpart')
  host.querySelector('button')!.click()
  await nextTick()
  expect(host.querySelector('div')).toBe(outer)
  expect(host.querySelector('i')).toBe(inner)
  expect(outer!.textContent).toBe('newupdated')
  dispose()
})
