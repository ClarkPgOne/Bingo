import { mount, nextTick, onCleanup, signal, type Signal } from '@bingo/core'
import { reactive } from '@bingo/store'
import { expect, it, vi } from 'vitest'

it('isolates leaf writes across six levels of recursive components', async () => {
  const cells = Array.from({ length: 1024 }, () => signal(0))
  const setup = vi.fn()
  const read = vi.fn((index: number) => cells[index].value)
  function Tree(props: { offset: number; width: number }): JSX.Element {
    const { offset, width } = props
    setup()
    if (width === 1) return <span>{read(offset)}</span>
    return (
      <div>
        {[0, 1, 2, 3].map((i) => (
          <Tree offset={offset + (i * width) / 4} width={width / 4} />
        ))}
      </div>
    )
  }
  const host = document.createElement('div')
  const stop = mount(() => <Tree offset={0} width={cells.length} />, host)
  try {
    const leaves = [...host.querySelectorAll('span')]
    expect(leaves).toHaveLength(1024)
    expect(setup).toHaveBeenCalledTimes(1365)
    expect(read).toHaveBeenCalledTimes(1024)
    read.mockClear()
    cells[37].value = 1
    cells[37].value = 2
    cells[1023].value = 3
    await nextTick()
    expect(read.mock.calls).toEqual([[37], [1023]])
    expect(leaves[37].textContent).toBe('2')
    expect(leaves[1023].textContent).toBe('3')
    expect(setup).toHaveBeenCalledTimes(1365)
    const current = host.querySelectorAll('span')
    expect(current).toHaveLength(leaves.length)
    expect(leaves.every((leaf, i) => leaf === current[i])).toBe(true)
  } finally {
    stop()
  }
})

it('keeps focus, selection and numeric types across updates to a thousand bound fields', async () => {
  const fields = Array.from({ length: 1000 }, (_, i) => signal<string | number>(i % 2 ? 0 : ''))
  const validate = vi.fn((value: string | number) => (value === '' ? 'empty' : 'valid'))
  function Field(props: { model: Signal<string | number> }) {
    const model = props.model
    const type = typeof model.value === 'number' ? 'number' : 'text'
    return (
      <label>
        <input type={type} bind:value={model.value} />
        <span>{validate(model.value)}</span>
      </label>
    )
  }
  const host = document.createElement('div')
  document.body.append(host)
  const stop = mount(
    () => (
      <form>
        {fields.map((model) => (
          <Field model={model} />
        ))}
      </form>
    ),
    host,
  )
  try {
    const inputs = [...host.querySelectorAll('input')]
    expect(inputs).toHaveLength(1000)
    expect(validate).toHaveBeenCalledTimes(1000)
    validate.mockClear()
    const text = inputs[500]
    const number = inputs[999]
    text.focus()
    text.value = 'bingo'
    text.setSelectionRange(1, 3, 'backward')
    text.dispatchEvent(new Event('input', { bubbles: true }))
    number.value = '-12.5'
    number.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    expect(fields[500].value).toBe('bingo')
    expect(fields[999].value).toBe(-12.5)
    expect(text.nextElementSibling?.textContent).toBe('valid')
    expect(validate.mock.calls).toEqual([['bingo'], [-12.5]])

    fields[999].value = 0
    fields[0].value = 'external'
    await nextTick()
    expect(number.value).toBe('0')
    expect(inputs[0].value).toBe('external')
    expect(validate).toHaveBeenCalledTimes(4)
    expect(document.activeElement).toBe(text)
    expect([text.selectionStart, text.selectionEnd, text.selectionDirection]).toEqual([
      1,
      3,
      'backward',
    ])
    const current = host.querySelectorAll('input')
    expect(current).toHaveLength(inputs.length)
    expect(inputs.every((input, i) => input === current[i])).toBe(true)
  } finally {
    stop()
    host.remove()
  }
})

it('cancels pending bindings and detaches retained controls over repeated root lifetimes', async () => {
  const host = document.createElement('div')
  const cleaned = vi.fn()
  const click = vi.fn()
  const retained: { input: HTMLInputElement; button: HTMLButtonElement; model: Signal<string> }[] =
    []
  function Editor(props: { model: Signal<string> }) {
    onCleanup(cleaned)
    return (
      <div>
        <input bind:value={props.model.value} />
        <button onClick={click}>save</button>
      </div>
    )
  }
  for (let i = 0; i < 30; i++) {
    const model = signal('initial')
    const stop = mount(() => <Editor model={model} />, host)
    const input = host.querySelector('input')!
    const button = host.querySelector('button')!
    retained.push({ input, button, model })
    input.value = 'edited'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(model.value).toBe('edited')
    button.click()
    model.value = 'pending'
    stop()
    expect(host.childNodes).toHaveLength(0)
  }
  await nextTick()
  expect(cleaned).toHaveBeenCalledTimes(retained.length)
  for (const { input, button, model } of retained) {
    expect(input.value).toBe('edited')
    input.value = 'late'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    button.click()
    expect(model.value).toBe('pending')
    model.value = 'after disposal'
  }
  await nextTick()
  expect(click).toHaveBeenCalledTimes(retained.length)
  expect(retained.every(({ input }) => input.value === 'late')).toBe(true)
})

it('unsubscribes inactive deep paths as a mounted view switches between existing branches', async () => {
  const state = reactive({
    active: 0,
    users: Array.from({ length: 3 }, (_, i) => ({
      profile: { settings: { display: { name: String(i) } } },
    })),
  })
  const read = vi.fn(() => state.users[state.active].profile.settings.display.name)
  const host = document.createElement('div')
  const stop = mount(() => <span>{read()}</span>, host)
  const label = host.querySelector('span')!
  try {
    for (let i = 1; i <= 12; i++) {
      const previous = state.users[state.active].profile
      state.active = i % state.users.length
      await nextTick()
      const current = state.users[state.active].profile
      expect(label.textContent).toBe(current.settings.display.name)
      read.mockClear()
      previous.settings.display.name = 'inactive'
      previous.settings = { display: { name: 'replaced' } }
      await nextTick()
      expect(read).not.toHaveBeenCalled()
      current.settings.display.name = 'active ' + i
      await nextTick()
      expect(read).toHaveBeenCalledOnce()
      expect(label.textContent).toBe('active ' + i)
    }
  } finally {
    stop()
  }
  read.mockClear()
  state.users[state.active].profile.settings.display.name = 'after disposal'
  state.active = 1
  await nextTick()
  expect(read).not.toHaveBeenCalled()
  expect(label.textContent).toBe('active 12')
})

it('avoids regions for constant sibling groups and keeps ownership of their effects', async () => {
  const host = document.createElement('div')
  const label = signal('A')
  const cleanup = vi.fn()
  function Leaf() {
    onCleanup(cleanup)
    return <span>{label.value}</span>
  }
  const stop = mount(
    () => (
      <div>
        {Array.from({ length: 12 }, () => (
          <Leaf />
        ))}
      </div>
    ),
    host,
  )
  expect(host.firstChild!.childNodes).toHaveLength(12)
  label.value = 'B'
  await nextTick()
  expect(host.textContent).toBe('B'.repeat(12))
  stop()
  expect(cleanup).toHaveBeenCalledTimes(12)
})

it('preserves getter receivers, child shapes and cleanup on a direct .value binding', async () => {
  const host = document.createElement('div')
  const cleaned = vi.fn()
  const source = {
    step: signal(0),
    get value() {
      onCleanup(cleaned)
      switch (this.step.value) {
        case 0:
          return 'initial'
        case 1:
          return [<b>one</b>, <i>two</i>]
        case 2:
          return null
        default:
          return 'final'
      }
    },
  }
  const dispose = mount(() => <p>{source.value}</p>, host)
  const parent = host.firstElementChild!
  expect(parent.textContent).toBe('initial')
  source.step.value = 1
  await nextTick()
  expect(parent.children).toHaveLength(2)
  expect(parent.textContent).toBe('onetwo')
  source.step.value = 2
  await nextTick()
  expect(parent.textContent).toBe('')
  source.step.value = 3
  await nextTick()
  expect(host.firstElementChild).toBe(parent)
  expect(parent.textContent).toBe('final')
  expect(cleaned).toHaveBeenCalledTimes(3)
  dispose()
  source.step.value = 0
  await nextTick()
  expect(cleaned).toHaveBeenCalledTimes(4)
  expect(parent.textContent).toBe('final')
})

it('preserves empty text nodes, siblings and SVG text on the first and subsequent writes', async () => {
  const host = document.createElement('div')
  const label = signal('')
  const count = signal(0)
  const stop = mount(
    () => (
      <section>
        <p>{label.value}</p>
        <strong>{count.value}</strong>
        <div>before {count.value} after</div>
        <svg>
          <text>{count.value}</text>
        </svg>
      </section>
    ),
    host,
  )
  try {
    const empty = host.querySelector('p')!.firstChild!
    const strong = host.querySelector('strong')!
    const number = strong.firstChild!
    const prefix = document.createTextNode('prefix')
    strong.prepend(prefix)
    const siblings = [...host.querySelector('div')!.childNodes]
    const svg = host.querySelector('text')!
    expect(empty.nodeType).toBe(Node.TEXT_NODE)
    expect(empty.textContent).toBe('')
    expect(number.textContent).toBe('0')
    expect(svg.namespaceURI).toBe('http://www.w3.org/2000/svg')
    for (const i of [1, 2]) {
      label.value = i === 1 ? 'live' : ''
      count.value = i
      await nextTick()
      expect(host.querySelector('p')!.firstChild).toBe(empty)
      expect(empty.textContent).toBe(label.value)
      expect(strong.firstChild).toBe(prefix)
      expect(prefix.textContent).toBe('prefix')
      expect(strong.lastChild).toBe(number)
      expect(number.textContent).toBe(String(i))
      const div = host.querySelector('div')!
      expect(div.textContent).toBe('before ' + i + ' after')
      expect(siblings.every((node, index) => div.childNodes[index] === node)).toBe(true)
      expect(svg.textContent).toBe(String(i))
    }
  } finally {
    stop()
  }
})

it('connects the first scalar signal read directly and reuses the region for later structures', async () => {
  const host = document.createElement('div')
  const cell = signal<string | number | null | HTMLElement>('one')
  const stop = mount(
    () => (
      <section>
        <div>{cell.value}</div>
        <p>{cell.value}</p>
      </section>
    ),
    host,
  )
  const div = host.querySelector('div')!
  const p = host.querySelector('p')!
  const text = div.firstChild
  cell.value = 2
  await nextTick()
  expect(div.firstChild).toBe(text)
  expect(div.textContent).toBe('2')
  expect(p.textContent).toBe('2')
  cell.value = null
  await nextTick()
  expect(div.textContent).toBe('')
  cell.value = 'again'
  await nextTick()
  expect(div.textContent).toBe('again')
  expect(p.textContent).toBe('again')
  cell.value = 'queued'
  stop()
  await nextTick()
  expect(div.textContent).toBe('again')
  expect(host.childNodes.length).toBe(0)
})

it('keeps nested component setup untracked in a dynamic region and disposes the right branch', async () => {
  const host = document.createElement('div')
  const show = signal(true),
    label = signal('A')
  const read = vi.fn(),
    cleanup = vi.fn()
  function Child(props: { label: string }) {
    read(props.label)
    onCleanup(cleanup)
    return <b>{props.label}</b>
  }
  const stop = mount(() => <section>{show.value && <Child label={label.value} />}</section>, host)
  label.value = 'B'
  await nextTick()
  expect(read).toHaveBeenCalledTimes(1)
  expect(host.textContent).toBe('B')
  show.value = false
  await nextTick()
  expect(cleanup).toHaveBeenCalledTimes(1)
  label.value = 'C'
  await nextTick()
  expect(host.textContent).toBe('')
  stop()
})
