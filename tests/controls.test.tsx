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

it('uses a proxy setter and the model type exposed by the proxy for two-way fields', async () => {
  const backing = signal(2)
  const hidden = signal('')
  const writes: number[] = []
  const source = new Proxy(hidden, {
    get(target, key, receiver) {
      return key === 'value' ? backing.value : Reflect.get(target, key, receiver)
    },
    set(target, key, value, receiver) {
      if (key !== 'value') return Reflect.set(target, key, value, receiver)
      writes.push(value)
      backing.value = Math.round(value)
      return true
    },
  })
  const host = document.createElement('section')
  const stop = mount(() => element('input', { 'bind:value': source }, []), host)
  const input = host.querySelector('input')!
  try {
    expect(input.value).toBe('2')
    input.value = '03.7'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    expect(writes).toEqual([3.7])
    expect(backing.value).toBe(4)
    expect(hidden.value).toBe('')
    expect(input.value).toBe('4')
  } finally {
    stop()
  }
  input.dispatchEvent(new Event('input'))
  expect(writes).toEqual([3.7])
})

it('keeps an own signal setter and its receiver when applying a control change', async () => {
  const source = signal(false)
  const backing = signal(false)
  let writes = 0
  Object.defineProperty(source, 'value', {
    get() {
      return backing.value
    },
    set(value: boolean) {
      expect(this).toBe(source)
      writes++
      backing.value = value
    },
  })
  const host = document.createElement('section')
  const stop = mount(() => element('input', { type: 'checkbox', 'bind:checked': source }, []), host)
  try {
    const input = host.querySelector('input')!
    input.checked = true
    input.dispatchEvent(new Event('change'))
    await nextTick()
    expect(writes).toBe(1)
    expect(backing.value).toBe(true)
    backing.value = false
    await nextTick()
    expect(input.checked).toBe(false)
  } finally {
    stop()
  }
})

it('preserves a queued sibling update when the second input sends the same value', async () => {
  const model = signal('')
  const input = () => element('input', { 'bind:value': model }, [])
  const host = document.createElement('section')
  const stop = mount(() => [input(), input()], host)
  try {
    const [a, b] = host.querySelectorAll('input')
    a.value = 'shared'
    a.dispatchEvent(new Event('input'))
    b.value = 'shared'
    b.dispatchEvent(new Event('input'))
    b.value = 'stale'
    await nextTick()
    expect([a.value, b.value, model.value]).toEqual(['shared', 'shared', 'shared'])
  } finally {
    stop()
  }
})

it('checks the live field after a custom setter changes the input', async () => {
  const model = signal('')
  const host = document.createElement('section')
  const source = {
    get value() {
      return model.value
    },
    set value(next: string) {
      model.value = next
      host.querySelector('input')!.value = ''
    },
  }
  const stop = mount(() => element('input', { 'bind:value': source }, []), host)
  try {
    const input = host.querySelector('input')!
    input.value = 'saved'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    expect([model.value, input.value]).toEqual(['saved', 'saved'])
  } finally {
    stop()
  }
})

it('keeps nested edits independent when a proxy normalizes the outer value', async () => {
  const outer = signal('')
  const inner = signal('')
  const host = document.createElement('section')
  const source = new Proxy(outer, {
    set(target, key, value, receiver) {
      if (key !== 'value') return Reflect.set(target, key, value, receiver)
      const second = host.querySelectorAll('input')[1]
      second.value = 'nested'
      second.dispatchEvent(new Event('input'))
      return Reflect.set(target, key, value.trim(), receiver)
    },
  })
  const stop = mount(
    () => [
      element('input', { 'bind:value': source }, []),
      element('input', { 'bind:value': inner }, []),
    ],
    host,
  )
  try {
    const [a, b] = host.querySelectorAll('input')
    a.value = ' trimmed '
    a.dispatchEvent(new Event('input'))
    await nextTick()
    expect([a.value, outer.value, b.value, inner.value]).toEqual([
      'trimmed',
      'trimmed',
      'nested',
      'nested',
    ])
  } finally {
    stop()
  }
})

it('refreshes a transformed proxy read when the forwarded write is unchanged', async () => {
  const model = signal('')
  const source = new Proxy(model, {
    get(target, key, receiver) {
      const result = Reflect.get(target, key, receiver)
      return key === 'value' ? result.toUpperCase() : result
    },
  })
  const host = document.createElement('section')
  const stop = mount(() => element('input', { 'bind:value': source }, []), host)
  try {
    const input = host.querySelector('input')!
    input.value = 'raw'
    input.dispatchEvent(new Event('input'))
    await nextTick()
    expect([model.value, input.value]).toEqual(['raw', 'RAW'])
  } finally {
    stop()
  }
})
