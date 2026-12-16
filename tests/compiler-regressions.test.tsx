import { expect, it } from 'vitest'
import { compile } from '@bingox/compiler'
import { mount, nextTick, onCleanup, signal } from 'bingox'
import { createContext } from 'bingox/components'
import * as client from 'bingox/hydrate'
import * as server from 'bingox/server'

it('switches a component held in a let and releases the previous view', async () => {
  const host = document.createElement('div')
  const stops: string[] = []
  function A() {
    onCleanup(() => stops.push('A'))
    return <b>A</b>
  }
  function B() {
    onCleanup(() => stops.push('B'))
    return <i>B</i>
  }
  let toggle!: () => void
  function App() {
    let View = A
    toggle = () => {
      View = B
    }
    return <View />
  }
  const stop = mount(App, host)
  try {
    expect(host.textContent).toBe('A')
    toggle()
    await nextTick()
    expect(host.textContent).toBe('B')
    expect(stops).toEqual(['A'])
  } finally {
    stop()
  }
  expect(stops).toEqual(['A', 'B'])
})

it('keeps destructured tags and their sibling props live without remounting on text edits', async () => {
  const host = document.createElement('div')
  function A() {
    return <b>A</b>
  }
  function B() {
    return <i>B</i>
  }
  const title = signal('One')
  const component = signal(A)
  type Fields = { View: typeof A; title: string }
  function Panel({ View, title }: Fields) {
    return (
      <article>
        <View />
        {title}
      </article>
    )
  }
  function Label(props: Fields) {
    const { View: Icon, title: text } = props
    return (
      <label>
        <Icon />
        {text}
      </label>
    )
  }
  const dispose = mount(
    () => (
      <main>
        <Panel View={component.value} title={title.value} />
        <Label View={component.value} title={title.value} />
      </main>
    ),
    host,
  )
  try {
    expect(host.textContent).toBe('AOneAOne')
    const old = host.querySelector('b')
    title.value = 'Two'
    await nextTick()
    expect(host.textContent).toBe('ATwoATwo')
    expect(host.querySelector('b')).toBe(old)
    component.value = B
    await nextTick()
    expect(host.textContent).toBe('BTwoBTwo')
  } finally {
    dispose()
  }
})

it('tracks changes to component-valued props and local context tags', async () => {
  const host = document.createElement('div')
  function A() {
    return <b>A</b>
  }
  function B() {
    return <i>B</i>
  }
  const Choice = createContext(A)
  function ReadChoice() {
    const View = Choice.use()
    return <View />
  }
  function Panel(props: { View: typeof A }) {
    return (
      <span>
        <props.View />
        <ReadChoice />
      </span>
    )
  }
  function App() {
    let View = A
    Choice.provide(View)
    return (
      <button
        onClick={() => {
          View = B
        }}
      >
        <Panel View={View} />
      </button>
    )
  }
  const stop = mount(App, host)
  try {
    expect(host.textContent).toBe('AA')
    host.querySelector('button')!.click()
    await nextTick()
    expect(host.textContent).toBe('BB')
  } finally {
    stop()
  }
})

it('tracks the root of member JSX tags with a default component prop', async () => {
  const host = document.createElement('div')
  function A() {
    return <b>A</b>
  }
  function B() {
    return <i>B</i>
  }
  const app = signal({ Icon: A })
  function Panel({ tools, caption = '' }: { tools: { Icon: typeof A }; caption?: string }) {
    return (
      <div>
        <tools.Icon />
        {caption}
      </div>
    )
  }
  const stop = mount(() => <Panel tools={app.value} />, host)
  try {
    expect(host.textContent).toBe('A')
    app.value = { Icon: B }
    await nextTick()
    expect(host.textContent).toBe('B')
  } finally {
    stop()
  }
})

it('leaves reactive bare calls unbound through assertions, optional calls and templates', () => {
  const host = document.createElement('div')
  function App() {
    let fn = function (this: unknown, ..._args: unknown[]) {
      return this === undefined
    }
    let obj = {
      run() {
        return this === obj
      },
    }
    return <p>{[fn(), fn?.(), fn!(), (fn as typeof fn)(), fn`hello`, obj.run()].join(',')}</p>
  }
  const stop = mount(App, host)
  try {
    expect(host.textContent).toBe('true,true,true,true,true,true')
  } finally {
    stop()
  }
})

function expectCode(source: string, code: string) {
  expect(() => compile(source)).toThrow(
    expect.objectContaining({ diagnostic: expect.objectContaining({ code }) }),
  )
}

it.each(['input', 'Field'])('diagnoses explicit computed handles on %s at compile time', (tag) => {
  const header = "import {computed as calc} from 'bingox'; import * as bx from 'bingox';"
  for (const target of [
    'n.value',
    'n!.value',
    'alias.value',
    'bx.computed(()=>1).value',
    '(n as any).value',
  ]) {
    expectCode(
      `${header}
        function App(){
          const n=calc(()=>1)
          const alias=n
          return <${tag} bind:value={${target}}/>
        }`,
      'BINGO_DERIVED_BINDING',
    )
  }
})

it.each(['input', 'Field'])(
  'rejects nested context writes on %s while allowing external mutable models',
  (tag) => {
    const header =
      "import {createContext} from 'bingox/components';const C=createContext({name:'',items:[]});"
    for (const target of [
      'value.name',
      'C.use().name',
      'nested.name',
      'value!.items[0].name',
      '(value.items[0] as Record).name',
    ]) {
      expectCode(
        `${header}
          function App(){
            const value=C.use()
            const nested=value.items[0]
            return <${tag} bind:value={${target}}/>
          }`,
        'BINGO_CONTEXT_READ',
      )
    }
    for (const header of [
      "import {Client} from './client';",
      "const Client={use(){return {name:''}}};",
    ]) {
      expect(() =>
        compile(
          `${header}
            function App(){
              const state=Client.use()
              return <${tag} bind:value={state.name}/>
            }`,
        ),
      ).not.toThrow()
    }
  },
)

it('hydrates a server-selected tag and replaces only the selected child', async () => {
  function view(ssr: boolean) {
    const source = `
      function A(){return <strong>A</strong>}
      function B(){return <i>B</i>}
      function Panel({View, title}){return <section><View/>{title}</section>}
      function Example(){
        let View=A
        let title='One'
        return <main><Panel View={View} title={title}/>
          <button onClick={()=>{View=B;title='Two'}}>Pick</button></main>
      }`
    const { code } = compile(source, { server: ssr, hydrate: !ssr })
    const js = code.replace(
      /import \{([^}]+)\} from ["']bingox\/(?:server|hydrate)["'];/g,
      (_, names: string) => 'const {' + names.replaceAll(' as ', ':') + '}=runtime;',
    )
    return new Function('runtime', js + '\nreturn Example')(ssr ? server : client)
  }
  const host = document.createElement('main')
  host.innerHTML = server.renderToString(view(true))
  const section = host.querySelector('section')!
  const child = host.querySelector('strong')!
  expect(section.textContent).toBe('AOne')
  const dispose = client.hydrate(view(false), host)
  try {
    expect(host.querySelector('strong')).toBe(child)
    host.querySelector('button')!.click()
    await nextTick()
    expect(host.querySelector('section')).toBe(section)
    expect(section.textContent).toBe('BTwo')
  } finally {
    dispose()
  }
})

it.each(['input', 'Field'])('follows read-only context aliases through patterns on %s', (tag) => {
  const source = (setup: string, target = 'user.name') => `
    import {createContext} from 'bingox/components'
    const Profile = createContext({ user: {name: ''}, team: {users: []} })
    function App() {
      const data = Profile.use()
      ${setup}
      return <${tag} bind:value={${target}}/>
    }`
  for (const setup of [
    'const {user} = data',
    'const {user} = Profile.use()',
    'const {team: {users: [, user]}} = data',
    'const alias = data; const {user: person} = alias; const user = person',
    'const user = data?.user',
    'const user = (data?.team?.users as any)?.[0]',
    'const { ...copy } = data; const user = copy.user',
  ]) {
    for (const options of [{}, { hydrate: true }, { server: true }]) {
      expect(() => compile(source(setup), options)).toThrow(
        expect.objectContaining({
          diagnostic: expect.objectContaining({ code: 'BINGO_CONTEXT_READ' }),
        }),
      )
    }
  }
  // A rest container is a fresh object. A default or an unrelated call can
  // supply a writable draft, so neither proves a read-only receiver.
  for (const setup of [
    'const {...user} = data.user',
    'const {user} = {user: {...data.user}}',
    'const {user = {name: ""}} = data',
    'const user = data?.user ?? {name: ""}',
    'const user = data.team.users.slice()',
  ]) {
    expect(() => compile(source(setup))).not.toThrow()
  }
})
