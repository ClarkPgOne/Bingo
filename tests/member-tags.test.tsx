import { expect, it } from 'vitest'
import { compile } from '@bingox/compiler'
import { mount, nextTick, onCleanup, signal } from 'bingox'
import { reactive as observe } from '@bingox/store'
import * as bx from 'bingox'
import { ActiveView as Choice, Page } from './context-keys'

it('switches tags from imported contexts and keeps sibling props live', async () => {
  const host = document.createElement('main')
  function Reader() {
    const View = Choice.use()
    const page = Page.use()
    return (
      <article>
        <View />
        <page.Panel title={page.title} />
      </article>
    )
  }
  function App() {
    let View = () => 'A'
    let page = {
      Panel: (props: { title: string }) => <span>First {props.title}</span>,
      title: 'one',
    }
    Choice.provide(View)
    Page.provide(page)
    return (
      <section>
        <Reader />
        <button onClick={() => (page.title = 'two')}>Rename</button>
        <button
          onClick={() => {
            View = () => 'B'
            page = { Panel: (props) => <span>Second {props.title}</span>, title: 'three' }
          }}
        >
          Switch
        </button>
      </section>
    )
  }
  const stop = mount(App, host)
  try {
    const article = host.querySelector('article')!
    expect(article.textContent).toBe('AFirst one')
    const span = article.querySelector('span')!
    const [rename, switchView] = host.querySelectorAll('button')
    rename.click()
    await nextTick()
    expect(article.textContent).toBe('AFirst two')
    expect(article.querySelector('span')).toBe(span)
    switchView.click()
    await nextTick()
    expect(article.textContent).toBe('BSecond three')
  } finally {
    stop()
  }
})

it('tracks auto and explicit record selectors and releases the selected views', async () => {
  const host = document.createElement('main')
  const stops: string[] = []
  function A() {
    onCleanup(() => stops.push('A'))
    return <i>A</i>
  }
  function B() {
    onCleanup(() => stops.push('B'))
    return <b>B</b>
  }
  const record = observe({ nested: { View: A } })
  function App() {
    'use bingox'
    const ui = { View: A, n: 0 }
    const panel = record
    return (
      <section>
        <ui.View />
        <panel.nested.View />
        <button onClick={() => ui.n++}>{ui.n}</button>
        <button
          onClick={() => {
            ui.View = B
            record.nested.View = B
          }}
        />
      </section>
    )
  }
  const stop = mount(App, host)
  try {
    expect(host.textContent).toBe('AA0')
    const [edit, switchView] = host.querySelectorAll('button')
    edit.click()
    await nextTick()
    expect(host.textContent).toBe('AA1')
    expect(stops).toEqual([])
    switchView.click()
    await nextTick()
    expect(host.textContent).toBe('BB1')
    expect(stops).toEqual(['A', 'A'])
  } finally {
    stop()
  }
  expect(stops).toEqual(['A', 'A', 'B', 'B'])
})

it('links explicit proxy and signal member tags to their selectors in default mode', async () => {
  const host = document.createElement('main')
  const A = () => 'A'
  const B = () => 'B'
  function App() {
    const ui = observe({ View: A })
    const choice = signal(A)
    const mirror = bx.computed(() => choice.value)
    return (
      <button
        onClick={() => {
          ui.View = B
          choice.value = B
        }}
      >
        <ui.View />
        <choice.value />
        <mirror.value />
      </button>
    )
  }
  const stop = mount(App, host)
  try {
    expect(host.textContent).toBe('AAA')
    host.querySelector('button')!.click()
    await nextTick()
    expect(host.textContent).toBe('BBB')
  } finally {
    stop()
  }
})

it('keeps plain namespaces and shadowed factory results static', () => {
  const code = compile(`
    import { reactive } from '@bingox/store'
    import * as UI from './ui'
    function App(reactive) {
      const plain = reactive({ View: UI.Button })
      return <section><plain.View/><UI.Button/></section>
    }
  `).code
  expect(code).not.toContain('=>')
})
