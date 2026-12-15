import { expect, it } from 'vitest'
import { compile } from '@bingo/compiler'
import { element, mount, nextTick, signal } from '@bingo/core'

const field =
  'function Field(){let name="Jane";return <label><input type="text" bind:value={name}/><span>{name}</span></label>}'
it('clones the inert field layout and attaches the binding only on the new node', () => {
  const [factory, body] = compile(field).code.split('function Field')
  expect(factory).toContain('template as')
  expect(factory).toContain('"type": "text"')
  expect(factory).not.toContain('bind:value')
  expect(body).toContain('firstChild')
  expect(body).toContain('lastChild')
  expect(body).toContain('"bind:value": name')
  for (const options of [{ hydrate: true }, { server: true }, { hot: true }])
    expect(compile(field, options).code).not.toContain('template as')
  for (const props of [
    'type="file"',
    'type="password"',
    'type={mode}',
    'type="radio"',
    'name="editor"',
    'value="test"',
    'ref={el}',
    'onInput={fn}',
    'autofocus',
    'is="custom"',
  ])
    expect(compile(field.replace('type="text"', props)).code, props).not.toContain('template as')
})
it('keeps cloned inputs, initial values, listeners and checkbox state independent', async () => {
  function Field() {
    let name = 'Jane'
    let enabled = false
    return (
      <article>
        <label>
          <input type="text" bind:value={name} />
          <span>{name}</span>
        </label>
        <label>
          <input type="checkbox" bind:checked={enabled} />
          <b>{enabled ? 'Yes' : 'No'}</b>
        </label>
      </article>
    )
  }
  const host = document.createElement('main')
  document.body.append(host)
  const stop = mount(
    () => (
      <>
        <Field />
        <Field />
      </>
    ),
    host,
  )
  const [a, b, c, d] = host.querySelectorAll('input')
  expect([a.value, b.checked, c.value, d.checked]).toEqual(['Jane', false, 'Jane', false])
  a.value = 'Jo'
  a.dispatchEvent(new Event('input'))
  b.click()
  await nextTick()
  expect(host.textContent).toBe('JoYesJaneNo')
  const title = host.querySelector('span')!
  stop()
  host.remove()
  a.value = 'after'
  a.dispatchEvent(new Event('input'))
  await nextTick()
  expect(title.textContent).toBe('Jo')
})
it('keeps member references live after replacement and mounting another instance', async () => {
  const v = signal({ amount: 2 })
  function Field() {
    return (
      <div>
        <input type="number" min="0" bind:value={v.value.amount} />
      </div>
    )
  }
  const host = document.createElement('section')
  const stop = mount(Field, host)
  const input = host.querySelector('input')!
  const old = v.value
  v.value = { amount: 4 }
  await nextTick()
  expect(input.value).toBe('4')
  input.value = '9'
  input.dispatchEvent(new Event('input'))
  expect(old.amount).toBe(2)
  expect(v.value.amount).toBe(9)
  stop()
  input.value = '13'
  input.dispatchEvent(new Event('input'))
  expect(v.value.amount).toBe(9)
})

it('mirrors changes across first and last controls without replacing the editing node', async () => {
  function Mirror() {
    let title = 'A'
    return (
      <section>
        <input bind:value={title} />
        <output>{title ? <b>{title}</b> : null}</output>
        <input bind:value={title} />
      </section>
    )
  }
  const host = document.createElement('div')
  const dispose = mount(Mirror, host)
  const [first, last] = host.querySelectorAll('input')
  last.value = ''
  last.dispatchEvent(new Event('input'))
  await nextTick()
  expect(first.value).toBe('')
  expect(host.querySelector('b')).toBeNull()
  first.value = 'Changed'
  first.dispatchEvent(new Event('input'))
  await nextTick()
  expect(host.querySelector('b')!.textContent).toBe('Changed')
  expect(host.querySelector('section')!.lastChild).toBe(last)
  expect(last.value).toBe('Changed')
  dispose()
})

it('notifies sibling checkboxes while skipping the input that already changed', async () => {
  const checked = signal(false)
  const input = () =>
    element('input', { type: 'checkbox', 'bind:checked': checked }, []) as HTMLInputElement
  const host = document.createElement('section')
  document.body.append(host)
  const dispose = mount(() => [input(), input()], host)
  const [a, b] = host.querySelectorAll('input')
  const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked')!
  let reads = 0
  Object.defineProperty(a, 'checked', {
    get() {
      reads++
      return native.get!.call(this)
    },
    set(value) {
      native.set!.call(this, value)
    },
  })
  a.checked = true
  a.dispatchEvent(new Event('change'))
  await nextTick()
  expect(reads).toBe(1)
  expect(checked.value).toBe(true)
  expect(b.checked).toBe(true)
  // Already queued writes must still run and read the latest value.
  checked.value = false
  a.dispatchEvent(new Event('change'))
  await nextTick()
  expect([a.checked, b.checked, checked.value]).toEqual([true, true, true])
  b.click()
  await nextTick()
  expect([a.checked, b.checked, checked.value]).toEqual([false, false, false])
  dispose()
  host.remove()
  a.checked = true
  a.dispatchEvent(new Event('change'))
  expect(checked.value).toBe(false)
})
it('keeps numeric normalization on the notifying path for the editing field', async () => {
  const state = signal(1)
  const host = document.createElement('section')
  const dispose = mount(() => element('input', { type: 'number', 'bind:value': state }, []), host)
  const input = host.querySelector('input')!
  input.value = '003'
  input.dispatchEvent(new Event('input'))
  await nextTick()
  expect(state.value).toBe(3)
  expect(input.value).toBe('3')
  dispose()
})

it('uses the latest model type even when control writes are still queued', async () => {
  const state = signal<string | number>('')
  const host = document.createElement('main')
  const stop = mount(() => element('input', { 'bind:value': state }, []), host)
  const input = host.querySelector('input')!
  try {
    state.value = 1
    input.value = '007'
    input.dispatchEvent(new Event('input'))
    expect(state.value).toBe(7)
    await nextTick()
    expect(input.value).toBe('7')

    state.value = ''
    input.value = '008'
    input.dispatchEvent(new Event('input'))
    expect(state.value).toBe('008')
    await nextTick()
    expect(input.value).toBe('008')
  } finally {
    stop()
  }
})

it('keeps text and select listeners paired with their original events through disposal', () => {
  const text = signal('a')
  const choice = signal('a')
  const host = document.createElement('section')
  const dispose = mount(
    () => [
      element('textarea', { 'bind:value': text }, []),
      element('select', { 'bind:value': choice }, [
        element('option', { value: 'a' }, ['A']),
        element('option', { value: 'b' }, ['B']),
      ]),
    ],
    host,
  )
  const textarea = host.querySelector('textarea')!
  const select = host.querySelector('select')!
  textarea.value = select.value = 'b'
  textarea.dispatchEvent(new Event('change'))
  select.dispatchEvent(new Event('input'))
  expect([text.value, choice.value]).toEqual(['a', 'a'])
  textarea.dispatchEvent(new Event('input'))
  select.dispatchEvent(new Event('change'))
  expect([text.value, choice.value]).toEqual(['b', 'b'])
  dispose()
  textarea.value = select.value = 'a'
  textarea.dispatchEvent(new Event('input'))
  select.dispatchEvent(new Event('change'))
  expect([text.value, choice.value]).toEqual(['b', 'b'])
})
