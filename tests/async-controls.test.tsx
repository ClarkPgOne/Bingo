import { compile } from '@bingox/compiler'
import { expect, it, vi } from 'vitest'
import { lazy, mount, nextTick, signal } from 'bingox'
import { element as claim, hydrate } from 'bingox/hydrate'

it('resynchronizes a single selection when options arrive, move or change value', async () => {
  const host = document.createElement('main')
  const items = signal<string[]>([])
  const choice = signal('b')
  const changed = vi.fn()
  function Menu() {
    return (
      <select bind:value={choice.value} onChange={changed}>
        {items.value.map((item) => (
          <option value={item}>{item}</option>
        ))}
      </select>
    )
  }
  const dispose = mount(Menu, host)
  const select = host.querySelector('select')!
  await Promise.resolve()
  items.value = ['a', 'b']
  await nextTick()
  expect(select.value).toBe('b')
  items.value = ['c', 'a', 'b']
  await nextTick()
  expect(select.selectedIndex).toBe(2)
  select.options[2].value = 'z'
  await Promise.resolve()
  expect(select.selectedIndex).toBe(-1)
  select.options[1].value = 'b'
  await Promise.resolve()
  expect(select.selectedIndex).toBe(1)
  expect(changed).not.toHaveBeenCalled()
  select.value = 'c'
  select.dispatchEvent(new Event('change'))
  await nextTick()
  expect(choice.value).toBe('c')
  dispose()
  select.value = 'b'
  select.add(new Option('Other', 'other'))
  await Promise.resolve()
  expect(select.value).toBe('b')
  expect(changed).toHaveBeenCalledOnce()
})

it('retains the adopted single-select draft and reconciles new implicit option values after hydration', async () => {
  const host = document.createElement('main')
  host.innerHTML = '<select><option selected>1</option><option>2</option></select>'
  const select = host.querySelector('select')!
  const choice = signal(1)
  select.value = '2'
  const dispose = hydrate(
    () =>
      claim('select', { 'bind:value': choice }, [
        claim('option', null, ['1']),
        claim('option', null, ['2']),
      ]),
    host,
  )
  expect(choice.value).toBe(2)
  select.options[1].firstChild!.textContent = '3'
  await Promise.resolve()
  expect(select.selectedIndex).toBe(-1)
  select.add(new Option('2'))
  await Promise.resolve()
  expect(select.value).toBe('2')
  expect(choice.value).toBe(2)
  dispose()
})

it('releases one lazy consumer without disturbing another waiting for the same load', async () => {
  const render = vi.fn((p: { id: string }) => <b>{p.id}</b>)
  let resolve!: (module: { default: typeof render }) => void
  const job = new Promise<{ default: typeof render }>((done) => {
    resolve = done
  })
  const load = vi.fn(() => job)
  const View = lazy(load, { fallback: () => 'loading' })
  const first = document.createElement('div')
  const second = document.createElement('div')
  const off = mount(() => <View id="first" />, first)
  const keep = mount(() => <View id="second" />, second)
  off()
  expect(second.textContent).toBe('loading')
  resolve({ default: render })
  await vi.waitFor(() => expect(second.textContent).toBe('second'))
  expect(first.childNodes).toHaveLength(0)
  expect(render).toHaveBeenCalledOnce()
  expect(load).toHaveBeenCalledOnce()
  keep()
})

it('loads option tracking only for selects in client compilation', () => {
  const app = 'function App(){let v="b";return <select bind:value={v}/>}'
  expect(compile(app).code).toContain('bingox/forms')
  expect(compile(app.replace('select', 'input')).code).not.toContain('bingox/forms')
  for (const mode of [{ server: true }, { hydrate: true }])
    expect(compile(app, mode).code).not.toContain('bingox/forms')
})

it('submits an empty option after an unmatched choice, even after the options change', async () => {
  const host = document.createElement('form')
  const items = signal(['', 'red'])
  const change = vi.fn()
  let set!: (value: string) => void
  function Menu() {
    let choice = 'missing'
    set = (value) => {
      choice = value
    }
    return (
      <select name="color" onChange={() => change(choice)} bind:value={choice}>
        {items.value.map((item) => (
          <option value={item}>{item || 'None'}</option>
        ))}
      </select>
    )
  }
  const dispose = mount(Menu, host)
  const select = host.querySelector('select')!
  const submitted = () => new FormData(host).get('color')
  try {
    expect([select.selectedIndex, submitted()]).toEqual([-1, null])
    set('')
    await nextTick()
    expect([select.selectedIndex, submitted()]).toEqual([0, ''])
    items.value = ['red']
    await nextTick()
    expect([select.selectedIndex, submitted()]).toEqual([-1, null])
    items.value = ['red', '']
    await nextTick()
    expect([select.selectedIndex, submitted()]).toEqual([1, ''])
    expect(change).not.toHaveBeenCalled()
    set('red')
    await nextTick()
    select.selectedIndex = -1
    select.dispatchEvent(new Event('change'))
    await nextTick()
    expect(change).toHaveBeenCalledWith('')
    expect([select.selectedIndex, submitted()]).toEqual([1, ''])
  } finally {
    dispose()
  }
})

it('commits the model before same-control handlers independent of attribute order', () => {
  const host = document.createElement('main')
  const seen: unknown[] = []
  function Controls() {
    let first = 1
    let second = 1
    let text = ''
    let checked = false
    let tags = ['a']
    return (
      <>
        <select onChange={() => seen.push(first)} bind:value={first}>
          <option>1</option>
          <option>2</option>
        </select>
        <select bind:value={second} onChange={() => seen.push(second)}>
          <option>1</option>
          <option>2</option>
        </select>
        <select multiple onChange={() => seen.push(tags)} bind:values={tags}>
          <option>a</option>
          <option>b</option>
        </select>
        <input onInput={() => seen.push(text)} bind:value={text} />
        <input type="checkbox" onChange={() => seen.push(checked)} bind:checked={checked} />
      </>
    )
  }
  const stop = mount(Controls, host)
  try {
    for (const select of host.querySelectorAll('select')) {
      select.selectedIndex = 1
      select.dispatchEvent(new Event('change', { bubbles: true }))
    }
    const [input, checkbox] = host.querySelectorAll('input')
    input.value = 'typed'
    input.dispatchEvent(new Event('input'))
    checkbox.checked = true
    checkbox.dispatchEvent(new Event('change'))
    expect(seen).toEqual([2, 2, ['b'], 'typed', true])
  } finally {
    stop()
  }
})

it('selects an empty option and commits before onChange on the original hydrated node', async () => {
  const form = document.createElement('form')
  form.innerHTML =
    '<select name="color"><option value="">None</option><option>red</option></select>'
  const select = form.querySelector('select')!
  const choice = signal('missing')
  const seen = vi.fn()
  const stop = hydrate(
    () =>
      claim(
        'select',
        { name: 'color', onChange: () => () => seen(choice.value), 'bind:value': choice },
        [claim('option', { value: '' }, ['None']), claim('option', null, ['red'])],
      ),
    form,
  )
  try {
    expect(form.querySelector('select')).toBe(select)
    expect(select.selectedIndex).toBe(-1)
    choice.value = ''
    await nextTick()
    expect(new FormData(form).get('color')).toBe('')
    select.value = 'red'
    select.dispatchEvent(new Event('change'))
    expect(seen).toHaveBeenCalledWith('red')
  } finally {
    stop()
  }
  select.value = ''
  select.dispatchEvent(new Event('change'))
  expect(seen).toHaveBeenCalledOnce()
  expect(choice.value).toBe('red')
})
