import { expect, it, vi } from 'vitest'
import { compile } from '@bingo/compiler'
import { mount, nextTick, signal } from '@bingo/core'
import { element as claim, hydrate } from '@bingo/core/hydrate'
import { element, renderToString } from '@bingo/core/server'

it('selects in both directions, including replacement options, then stops on disposal', async () => {
  const host = document.createElement('div')
  const check = vi.fn()
  const extra = signal(false)
  function Filters() {
    let tags = ['green', 'blue']
    return (
      <>
        <select
          multiple
          bind:values={tags}
          onChange={() => check(tags)}
          ref={(node) => check(node.value)}
        >
          <option value="red">Red</option>
          <optgroup label="Other">
            <option value="green">Green</option>
            {extra.value && <option value="blue">Blue</option>}
          </optgroup>
        </select>
        <output>{tags.join(',')}</output>
        <button
          onClick={() => {
            tags = []
          }}
        >
          Clear
        </button>
      </>
    )
  }
  const stop = mount(Filters, host)
  const select = host.querySelector('select')!
  const selection = () => Array.from(select.selectedOptions, (o) => o.value)
  expect(check).toHaveBeenCalledWith('green')
  expect(selection()).toEqual(['green'])
  extra.value = true
  await nextTick()
  expect(selection()).toEqual(['green', 'blue'])
  select.options[0].selected = true
  select.options[1].selected = false
  select.dispatchEvent(new Event('change'))
  expect(check).toHaveBeenCalledWith(['red', 'blue'])
  await nextTick()
  expect(host.querySelector('output')!.textContent).toBe('red,blue')
  host.querySelector('button')!.click()
  await nextTick()
  expect(selection()).toEqual([])
  stop()
  select.options[0].selected = true
  select.dispatchEvent(new Event('change'))
  expect(check).toHaveBeenCalledTimes(2)
})

it('waits for compositionend without replacing the live draft or committing twice', async () => {
  const host = document.createElement('div')
  const changed = vi.fn()
  const state = signal('start')
  const field = {
    get text() {
      return state.value
    },
    set text(v: string) {
      changed(v)
      state.value = v
    },
  }
  const stop = mount(() => <input type="text" bind:committed={field.text} />, host)
  const node = host.querySelector('input')!
  expect(node.value).toBe('start')
  node.dispatchEvent(new CompositionEvent('compositionstart'))
  node.value = 'caf'
  node.dispatchEvent(new InputEvent('input', { isComposing: true }))
  expect(state.value).toBe('start')
  state.value = 'external'
  await nextTick()
  expect(node.value).toBe('caf')
  node.value = 'café'
  node.dispatchEvent(new CompositionEvent('compositionend'))
  node.dispatchEvent(new InputEvent('input'))
  expect(changed).toHaveBeenCalledTimes(1)
  expect(state.value).toBe('café')
  node.value = 'other'
  node.dispatchEvent(new InputEvent('input'))
  expect(state.value).toBe('other')
  stop()
  node.value = 'gone'
  node.dispatchEvent(new InputEvent('input'))
  node.dispatchEvent(new CompositionEvent('compositionend'))
  expect(state.value).toBe('other')
})

it('uses server defaults and preserves edits, including deselection and disabled options', async () => {
  const host = document.createElement('div')
  const tags = signal(['a&b', 'locked'])
  const text = signal('a&b')
  const html = renderToString(() => [
    element('select', { 'bind:values': tags, multiple: true }, [
      element('option', { value: 'a&b' }, ['A']),
      element('option', null, ['B']),
      element('optgroup', { disabled: true }, [element('option', { value: 'locked' }, ['Locked'])]),
    ]),
    element('textarea', { 'bind:committed': text }, []),
  ])
  expect(html).toBe(
    '<select multiple><option value="a&amp;b" selected>A</option><option>B</option><optgroup disabled><option value="locked" selected>Locked</option></optgroup></select><textarea>a&amp;b</textarea>',
  )
  function Fields() {
    return [
      claim('select', { multiple: true, 'bind:values': tags }, [
        claim('option', { value: 'a&b' }, ['A']),
        claim('option', null, ['B']),
        claim('optgroup', { disabled: true }, [claim('option', { value: 'locked' }, ['Locked'])]),
      ]),
      claim('textarea', { 'bind:committed': text }, []),
    ]
  }
  host.innerHTML = html
  const old = host.querySelector('select')!
  old.selectedIndex = -1
  const input = host.querySelector('textarea')!
  input.value = 'draft'
  const stop = hydrate(Fields, host)
  expect(host.querySelector('select')).toBe(old)
  expect(tags.value).toEqual(['locked'])
  expect(text.value).toBe('draft')
  expect(old.options[0].defaultSelected).toBe(true)
  old.options[1].selected = true
  old.dispatchEvent(new Event('change'))
  expect(tags.value).toEqual(['B', 'locked'])
  tags.value = ['a&b']
  text.value = 'reset'
  await nextTick()
  expect(old.value).toBe('a&b')
  expect(input.value).toBe('reset')
  stop()
  host.innerHTML = html
  tags.value = ['B']
  const dispose = hydrate(Fields, host)
  expect(host.querySelector('select')!.value).toBe('B')
  expect(host.querySelector('textarea')!.value).toBe('reset')
  dispose()
})

it('checks the control, binding and data type and keeps ordinary bundles independent', () => {
  for (const markup of [
    '<select bind:values={v}/>',
    '<select multiple={false} bind:values={v}/>',
    '<select multiple bind:values={v} value="A"/>',
    '<input type="file" bind:committed={v}/>',
    '<input bind:committed={v} bind:value={v}/>',
    '<div bind:committed={v}/>',
  ])
    expect(() => compile('function App(){let v="";return ' + markup + '}')).toThrow(
      /incompatible form control/,
    )
  expect(() => element('select', { multiple: true, 'bind:values': signal([1]) }, [])).toThrow(
    /array of strings/,
  )
  expect(compile('function App(){let v="";return <input bind:value={v}/>}').code).not.toContain(
    '@bingo/core/forms',
  )
  const source = 'function App(){let v="";return <input bind:committed={v}/>}'
  expect(compile(source, { hot: true }).code).toContain('@bingo/core/forms')
  for (const mode of [{ hydrate: true }, { server: true }])
    expect(compile(source, mode).code).not.toContain('@bingo/core/forms')
})
