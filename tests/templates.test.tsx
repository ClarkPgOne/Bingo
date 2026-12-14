import { describe, expect, it, vi } from 'vitest'
import { compile } from '@bingo/compiler'
import { mount, nextTick, onCleanup, signal, type Signal } from '@bingo/core'

describe('compiled HTML templates', () => {
  it('hoists one static skeleton, leaving all reads inside the component', () => {
    const code = compile(`function Row(props) {
      const amount = props.total
      return <article class="row"><header><b>Item</b></header> <span>{amount.value}</span>
        <small><i>{props.name}</i></small></article>
    }`).code
    const [factory, instance] = code.split('function Row')
    expect(factory).toContain('template as')
    expect(factory.match(/#__PURE__/g)).toHaveLength(1)
    expect(factory).toContain('"article"')
    expect(factory).not.toMatch(/amount|props/)
    expect(instance).toContain('childNodes[2]')
    expect(instance).toContain('amount, null')
    expect(instance).toContain('() => props.name')
  })

  it('isolates cloned hosts, static attributes, empty text, structure changes and cleanup', async () => {
    const one = signal<string | null>('A')
    const two = signal<string | null>('B')
    const reads = vi.fn()
    const cleanup = vi.fn()
    function Badge(props: { name: Signal<string | null> }) {
      const name = props.name
      const status = () => {
        const value = name.value
        reads(value)
        onCleanup(() => cleanup(value))
        return value ? <u>{value}</u> : null
      }
      return (
        <article class="badge">
          <b>Employee</b> <span>{name.value}</span>
          <footer>
            <small>{status()}</small>
          </footer>
        </article>
      )
    }
    const a = document.createElement('div')
    const b = document.createElement('div')
    const dispose = mount(() => <Badge name={one} />, a)
    const other = mount(() => <Badge name={two} />, b)
    const first = a.querySelector('b')!
    first.textContent = 'Changed'
    const span = b.querySelector('span')!
    expect(b.querySelector('b')!.textContent).toBe('Employee')
    expect(a.querySelector('u')!.textContent).toBe('A')
    one.value = null
    await nextTick()
    expect(a.querySelector('u')).toBeNull()
    expect(a.querySelector('span')!.textContent).toBe('')
    expect(cleanup).toHaveBeenCalledWith('A')
    expect(reads).toHaveBeenCalledTimes(3)
    expect(b.textContent).toBe('Employee BB')
    expect(b.querySelector('span')).toBe(span)
    expect(b.firstElementChild!.className).toBe('badge')
    dispose()
    one.value = 'stopped'
    two.value = 'live'
    await nextTick()
    expect(reads).toHaveBeenCalledTimes(4)
    expect(b.textContent).toBe('Employee livelive')
    expect(a.childNodes.length).toBe(0)
    other()
    expect(cleanup).toHaveBeenCalledTimes(4)
  })

  it('keeps event handlers, refs, form state and custom or SVG nodes out of factories', () => {
    for (const jsx of [
      '<div onClick={act}><i>{x}</i></div>',
      '<section ref={el}><span>{x}</span></section>',
      '<svg><text>{x}</text></svg>',
      '<article><input value={x}/></article>',
      '<my-badge name="a"><i>{x}</i></my-badge>',
      '<div><Card name="one"/></div>',
    ])
      expect(compile('const Demo = () => ' + jsx).code).not.toContain('template as')
  })

  it('does not traverse forms through DOM properties that named controls can shadow', () => {
    for (const name of ['firstChild', 'childNodes', 'cloneNode']) {
      const code = compile(
        `function Form() { return <form><span>{x}</span><button name="${name}">Save</button></form> }`,
      ).code
      const [factory, instance] = code.split('function Form')
      expect(factory).not.toContain('"form"')
      expect(instance).toContain('"form"')
      expect(instance).not.toMatch(/\.(firstChild|childNodes)/)
    }
  })

  it('does not interpret a nested JSX expression as a static clone or detach its event listener', () => {
    const act = vi.fn()
    const host = document.createElement('section')
    const stop = mount(() => <div class="box">{<button onClick={act}>Test</button>}</div>, host)
    const button = host.querySelector('button')!
    button.click()
    stop()
    button.click()
    expect(act).toHaveBeenCalledOnce()
  })
})
