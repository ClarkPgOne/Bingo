import { compile } from '@bingo/compiler'
import { derived, mount, nextTick, signal } from '@bingo/core'
import { describe, expect, it, vi } from 'vitest'

describe('local JSX component inlining', () => {
  it('merges nested literal components and a forwarded read into the card shell', () => {
    const { code } = compile(`
      function Category() { return <span class="category">Office supplies</span> }
      function Warehouse() { return <footer><small>Warehouse A</small></footer> }
      function Title(props) { return <h3>{props.name}</h3> }
      function Heading(props) { return <header><Category/><Title name={props.title}/></header> }
      function Card(row) {
        return <article><Heading title={row.value}/><Title name="Stock"/><Warehouse/></article>
      }
    `)
    expect(code).not.toContain('component as')
    const [factories, card] = code.split('function Card')
    const shell = factories.slice(
      factories.indexOf('"article"'),
      factories.indexOf('function Category'),
    )
    expect(shell).toContain('Office supplies')
    expect(shell).toContain('Warehouse A')
    expect(shell).toContain('Stock')
    expect(shell).not.toContain('row.value')
    expect(card).toContain('() => row.value')
  })

  it('leaves a component call intact when eval could reassign it', () => {
    const { code } = compile(`
      function Price(){ return <span>9</span> }
      function App(){ eval("Price = replacement"); return <Price/> }
    `)
    expect(code).toContain('component as')
  })

  it('keeps subscriptions local to each instance and stops reading after disposal', async () => {
    function Title(props: { name: string }) {
      return <h3>{props.name}</h3>
    }
    function Heading(props: { title: string }) {
      return (
        <header>
          <Title name={props.title} />
        </header>
      )
    }
    const a = signal('one')
    const b = signal('two')
    const read = vi.fn(() => a.value)
    const row = {
      get value() {
        return read()
      },
    }
    const host = document.createElement('div')
    const stop = mount(
      () => (
        <section>
          <Heading title={row.value} />
          <Heading title={b.value} />
          <Title name="  fixed  " />
        </section>
      ),
      host,
    )
    const headings = [...host.querySelectorAll('h3')]
    expect(headings.map((node) => node.textContent)).toEqual(['one', 'two', '  fixed  '])
    expect(read).toHaveBeenCalledTimes(1)
    b.value = 'second'
    await nextTick()
    expect(read).toHaveBeenCalledTimes(1)
    a.value = 'first'
    await nextTick()
    expect(headings.map((node) => node.textContent)).toEqual(['first', 'second', '  fixed  '])
    expect(read).toHaveBeenCalledTimes(2)
    stop()
    a.value = 'detached'
    await nextTick()
    expect(read).toHaveBeenCalledTimes(2)
    expect(headings[0].textContent).toBe('first')
  })

  it('keeps reactive reads inside their text binding and releases the branch', async () => {
    function Label(props: { text: string }) {
      return <b>{props.text}</b>
    }
    const shown = signal(true)
    const text = signal('one')
    const visited = vi.fn()
    const host = document.createElement('div')
    const stop = mount(
      () => <div>{shown.value && (visited(), (<Label text={text.value} />))}</div>,
      host,
    )
    const label = host.querySelector('b')!
    text.value = 'two'
    await nextTick()
    expect(visited).toHaveBeenCalledTimes(1)
    expect(host.querySelector('b')).toBe(label)
    expect(label.textContent).toBe('two')
    shown.value = false
    await nextTick()
    text.value = 'three'
    await nextTick()
    expect(host.querySelector('b')).toBeNull()
    expect(label.textContent).toBe('two')
    stop()
  })

  it('preserves spaces around JSX comments and verbatim literal props', () => {
    function Price(p: { amount: string }) {
      return (
        <p>
          Cost {/* keep the separator */}
          {p.amount} <i>USD</i>
        </p>
      )
    }
    const host = document.createElement('div')
    const stop = mount(
      () => (
        <section>
          <Price amount=" 9 " />
          <Price amount={'a\nb'} />
        </section>
      ),
      host,
    )
    expect([...host.querySelectorAll('p')].map((p) => p.textContent)).toEqual([
      'Cost  9  USD',
      'Cost a\nb USD',
    ])
    stop()
  })

  it('rewrites caller-local let and derived bindings after substitution', async () => {
    function Status(p: { value: number }) {
      return <output>{p.value}</output>
    }
    function Counter() {
      let count = 1
      const double = derived(() => count * 2)
      return (
        <main>
          <Status value={count} />
          <Status value={double} />
          <button onClick={() => count++}>Add</button>
        </main>
      )
    }
    const host = document.createElement('div')
    const stop = mount(Counter, host)
    host.querySelector('button')!.click()
    await nextTick()
    expect([...host.querySelectorAll('output')].map((el) => el.textContent)).toEqual(['2', '4'])
    stop()
  })

  it('keeps effectful, captured, late, shadowed and unsupported components intact', () => {
    for (const source of [
      'function X(){ return <strong>{outside}</strong> } const page = <X/>',
      'function X(){ start(); return <b>OK</b> } const page = <X/>',
      'function X(){ return <a onClick={act}>Link</a> } const page = <X/>',
      'function X(){ return <span ref={save}/> } const page = <X/>',
      'function X(){ return <svg><path/></svg> } const page = <X/>',
      'function X(){ return <text>OK</text> } const page = <svg><X/></svg>',
      'function X(){ return <b>OK</b> } X = other; const page = <X/>',
      'function X(){ return <b>OK</b> } function Page(X){ return <X/> }',
      'const page = <X/>; function X(){ return <b>Late</b> }',
      'function X(p){ return <b>{p.title}</b> } const page = <X title={later}/>; const later = 3',
      'function X(p){ return <b>{p.title}</b> } const page = <X title={read()}/>',
      'function X(p){ return <b>{p.title}</b> } const page = <X title={() => 3}/>',
      'function X(p){ return <b>{p.title++}</b> } const page = <X title={3}/>',
      'function X(p){ return <b>{p.children}</b> } const page = <X>hello</X>',
      'function X(p){ return <b>{p.title}</b> } const page = <X/>',
    ])
      expect(compile(source).code, source).toContain('component as')
  })

  it('bounds duplication and leaves cyclic references alone', () => {
    const chain = ['function Level0(){return <i>leaf</i>}']
    for (let i = 1; i <= 16; i++) {
      const child = '<Level' + (i - 1) + '/>'
      chain.push('function Level' + i + '(){ return <div>' + child + child + '</div> }')
    }
    const result = compile(chain.join('\n') + '\nconst page = <Level16/>').code
    expect(result).toContain('component as')
    expect(result.length).toBeLessThan(50000)
    const cycle = compile('function A(){return <B/>} function B(){return <A/>}')
    expect(cycle.code).toContain('component as')
  })
})
