import { it, expect, vi } from 'vitest'
import { compile } from '@bingox/compiler'
import { mount, nextTick, createRoot, signal, effect, derived } from 'bingox'
import { createContext, createContext as define, inject, provide } from 'bingox/components'
import { Amount as Count, Client, Profile, PanelClient } from './context-keys'

it('uses an imported token and reads the latest value in events, effects and automatic mode', async () => {
  const host = document.createElement('main')
  const log = vi.fn()
  function Display() {
    'use bingox'
    const count = Count.use()
    const change = Count.useSetter()
    const double = count * 2
    effect(() => log(count))
    return <button onClick={() => change(count + 1)}>{double}</button>
  }
  function App() {
    let n = 3
    Count.provide(n, (next) => {
      n = Math.min(6, next)
    })
    return (
      <div>
        <Display />
        <output>{n}</output>
      </div>
    )
  }
  const stop = mount(App, host)
  const button = host.querySelector('button')!
  expect(button.textContent).toBe('6')
  button.click()
  button.click()
  await nextTick()
  expect(button.textContent).toBe('10')
  expect(host.querySelector('output')!.textContent).toBe('5')
  expect(log.mock.calls).toEqual([[3], [5]])
  button.click()
  button.click()
  await nextTick()
  expect(button.textContent).toBe('12')
  stop()
  button.click()
  await nextTick()
  expect(log.mock.calls).toEqual([[3], [5], [6]])
})

it('makes only provided plain records deep, protects nested arrays and tracks live child reads', async () => {
  const host = document.createElement('main')
  let read!: () => ReturnType<typeof Profile.use>
  function Child() {
    const profile = Profile.use()
    read = () => profile
    const name = derived(() => profile.name.toUpperCase())
    return (
      <output>
        {name} {profile.scores.join(',')}
      </output>
    )
  }
  function Panel() {
    const profile = { name: 'Ann', scores: [2] }
    const unrelated = { n: 0 }
    Profile.provide(profile)
    return (
      <div>
        <Child />
        <small>{unrelated.n}</small>
        <button
          onClick={() => {
            profile.name = 'Ben'
            profile.scores.push(5)
            unrelated.n++
          }}
        >
          Change
        </button>
      </div>
    )
  }
  const stop = mount(Panel, host)
  const output = host.querySelector('output')!
  expect(output.textContent).toBe('ANN 2')
  const original = read()
  expect(() => Reflect.set(original, 'name', 'unsafe')).toThrow(/read-only/)
  expect(() => Array.prototype.push.call(original.scores, 3)).toThrow(/read-only/)
  host.querySelector('button')!.click()
  await nextTick()
  expect(read()).toBe(original)
  expect(output.textContent).toBe('BEN 2,5')
  expect(host.querySelector('small')!.textContent).toBe('0')
  stop()
})

it('follows record replacement with an imported context and releases obsolete subscriptions', async () => {
  const host = document.createElement('main')
  const render = vi.fn((text: string) => text)
  function Reader() {
    const data = Profile.use()
    return <p>{render(data.name)}</p>
  }
  function Page() {
    let user = { name: 'one', scores: [] as number[] }
    const old = user
    Profile.provide(user)
    return (
      <section>
        <Reader />
        <button onClick={() => (user = { name: 'two', scores: [] })}>Replace</button>
        <button onClick={() => (user.name = 'three')}>Edit</button>
        <button onClick={() => (old.name = 'stale')}>Edit stale</button>
      </section>
    )
  }
  const stop = mount(Page, host)
  for (const button of host.querySelectorAll('button')) {
    button.click()
    await nextTick()
  }
  expect(render.mock.calls).toEqual([['one'], ['two'], ['three']])
  stop()
})

it('supports aliases and keeps the factory default isolated from both APIs', () => {
  const Theme = define('light')
  const Local = Theme
  function Read() {
    const theme = Local.use()
    return <span>{theme}</span>
  }
  function Page() {
    let theme = 'dark'
    Local.provide(theme)
    return (
      <div>
        <Read />
        {inject(Theme)}
      </div>
    )
  }
  const host = document.createElement('main')
  const stop = mount(Page, host)
  expect(host.textContent).toBe('darkdark')
  stop()
  expect(Theme.use()).toBe('light')
  expect(() => Theme.useSetter()).toThrow(/read-only/)
  createRoot((dispose) => {
    provide(Theme, 'legacy')
    expect(Theme.use()).toBe('legacy')
    dispose()
  })
})

it('distinguishes an explicit undefined from no provider and supports function-valued defaults', () => {
  const Value = createContext<string | undefined>('default')
  const Format = createContext((value: number) => String(value))
  function View() {
    const format = Format.use()
    return <output>{format(9)}</output>
  }
  function App() {
    Value.provide(undefined)
    expect(Value.use()).toBeUndefined()
    Format.provide(function (this: unknown, n: number) {
      expect(this).toBeUndefined()
      return String(n * 2)
    })
    return <View />
  }
  const host = document.createElement('main')
  const dispose = mount(App, host)
  expect(host.textContent).toBe('18')
  dispose()
  expect(Value.use()).toBe('default')
})

it('keeps legacy signal identity, string keys and symbol keys intact', () => {
  const state = signal(1)
  const Shared = createContext(state)
  const key = Symbol('user')
  createRoot((dispose) => {
    provide(Shared, state)
    provide(key, 'name')
    provide('plain', false)
    expect(inject(key)).toBe('name')
    expect(inject('plain')).toBe(false)
    expect(inject(Shared)).toBe(state)
    inject(Shared).value++
    expect(state.value).toBe(2)
    dispose()
  })
})

it('leaves ordinary objects, parameters, and similarly named imports alone', () => {
  const source =
    "const Client = {use(){return 'x'},provide() {}};function Search(){let term='';Client.provide(term);const name=Client.use();return <i>{name}</i>}"
  expect(compile(source).code).not.toMatch(/__bingox|bingox\/components/)
  const host = document.createElement('div')
  function App() {
    const data = { id: 1 }
    const original = Client.provide(data)
    const v = Client.use()
    expect(data).toBe(original)
    return <p>{v}</p>
  }
  const stop = mount(App, host)
  expect(host.textContent).toBe('v1')
  stop()
  const other = compile(`import { createContext } from 'bingox/components'
    const Theme=createContext('light')
    function F(Theme){ const a=Theme.use();return <div>{a}</div> }`)
  expect(other.code).not.toContain('__bingox')
})

it('reports direct writes to a context consumer and does not silently bind a readonly local', () => {
  const start = "import {createContext} from 'bingox/components'; const K=createContext(0);"
  for (const source of ['let x=K.use()', 'const x=K.use();x++']) {
    expect(() => compile(start + 'function Reader(){' + source + '}')).toThrow(/read-only/)
  }
  expect(() =>
    compile(start + 'function Reader(){const x=K.use();return <input bind:value={x}/> }'),
  ).toThrow(/derived/)
})

it('guards imported providers without reading a later alias before initialization', async () => {
  function Reader() {
    const profile = Profile.use()
    return <span>{profile.name}</span>
  }
  function App() {
    const profile = { name: 'before', scores: [1] }
    const Alias = Profile
    Alias.provide(profile)
    return (
      <button onClick={() => (profile.name = 'after')}>
        <Reader />
      </button>
    )
  }
  const host = document.createElement('main')
  const stop = mount(App, host)
  expect(host.textContent).toBe('before')
  host.querySelector('button')!.click()
  await nextTick()
  expect(host.textContent).toBe('after')
  stop()
})

it('calls a foreign use method once with its original receiver when it returns a JSX tag', async () => {
  const use = vi.spyOn(PanelClient, 'use')
  const host = document.createElement('main')
  function App() {
    const View = PanelClient.use()
    let n = 0
    return (
      <button onClick={() => n++}>
        <View />
        {n}
      </button>
    )
  }
  const stop = mount(App, host)
  try {
    expect(host.textContent).toBe('Ready0')
    host.querySelector('button')!.click()
    await nextTick()
    expect(host.textContent).toBe('Ready1')
    expect(use).toHaveBeenCalledTimes(1)
    expect(use.mock.contexts[0]).toBe(PanelClient)
  } finally {
    stop()
  }
})

it('handles a namespace context factory', () => {
  const { code } = compile(
    "import * as bx from 'bingox/components';const C=bx.createContext(0);function Reader(){const n=C.use();return <b>{n}</b>}",
  )
  expect(code).toContain('__bingoxRead')
})

it('forwards props and explicit signals without erasing TS-wrapped live reads', async () => {
  const Title = createContext('base')
  function Consumer() {
    const label = Title.use()!
    return <i>{label}</i>
  }
  function Pass(props: { text: string }) {
    Title.provide(props.text)
    return <Consumer />
  }
  function Local({ text: caption }: { text: string }) {
    Title.provide(caption as string)
    return <Consumer />
  }
  function Source() {
    const text = signal('one')
    Title.provide(text.value)
    return (
      <div>
        <Consumer />
        <button onClick={() => (text.value = 'two')}>Next</button>
      </div>
    )
  }
  function Page() {
    let text = 'one'
    Title.provide(text satisfies string)
    return (
      <main>
        <Consumer />
        <Pass text={text} />
        <Local text={text} />
        <button onClick={() => (text = 'two')}>Edit</button>
        <Source />
      </main>
    )
  }
  const host = document.createElement('main')
  const stop = mount(Page, host)
  const labels = () => [...host.querySelectorAll('i')].map((node) => node.textContent)
  expect(labels()).toEqual(['one', 'one', 'one', 'one'])
  for (const button of host.querySelectorAll('button')) button.click()
  await nextTick()
  expect(labels()).toEqual(['two', 'two', 'two', 'two'])
  stop()
})

it('does not bind a context function to the internal reader through type assertions', () => {
  const F = createContext<() => string>()
  function Render() {
    const fn = F.use()
    return <b>{fn!()}</b>
  }
  function App() {
    F.provide(function (this: unknown) {
      return this === undefined ? 'free' : 'bound'
    })
    return <Render />
  }
  const host = document.createElement('div')
  const stop = mount(App, host)
  expect(host.textContent).toBe('free')
  stop()
})
