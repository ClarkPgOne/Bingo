import { describe, expect, it } from 'vitest'
import { compile } from '@bingox/compiler'
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript'
import * as runtime from 'bingox'
import * as components from 'bingox/components'

// Exercise the generated JavaScript in both prop modes. Remove type assertions
// only after the JSX compiler has inspected the original TypeScript bindings.
function mountSource(source: string, reactiveProps: boolean, state: unknown) {
  const host = document.createElement('main')
  const { code } = compile(source, { reactiveProps })
  const js = transpileModule(code, {
    compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
  }).outputText
  const App = new Function('exports', 'require', 'state', js + '\nreturn App')(
    {},
    (name: string) => (name === 'bingox/components' ? components : runtime),
    state,
  )
  return { host, stop: runtime.mount(App, host) }
}

describe.each([true, false])('compiler compatibility with reactiveProps=%s', (reactiveProps) => {
  it.each([
    ['{field}', 'field={state}'],
    ['{item:field,...rest}', 'item={state}'],
    ['{line:{field}}', 'line={{field:state}}'],
    ['{field=makeDefault()}', 'field={state}'],
  ])('allows writing through a signal in %s', async (pattern, prop) => {
    const state = runtime.signal('A')
    const { host, stop } = mountSource(
      `
      function Field(p){return <button onClick={()=>p.onUpdateValue(p.value+'!')}>{p.value}</button>}
      function Editor(${pattern}) {
        return <div><input bind:value={field.value}/><Field bind:value={field.value}/></div>
      }
      function App(){return <Editor ${prop}/>}
    `,
      reactiveProps,
      state,
    )
    try {
      const input = host.querySelector('input')!
      const button = host.querySelector('button')!
      input.value = 'B'
      input.dispatchEvent(new Event('input'))
      await runtime.nextTick()
      expect(state.value).toBe('B')
      expect(button.textContent).toBe('B')
      button.click()
      await runtime.nextTick()
      expect(state.value).toBe('B!')
      expect(input.value).toBe('B!')
    } finally {
      stop()
    }
  })

  it.each(['Field', 'input'])(
    'still rejects direct and type-asserted writes to props on %s',
    (tag) => {
      for (const receiver of ['props', '(props as Fields)']) {
        expect(() =>
          compile(
            `function Editor(props) {
        return <${tag} bind:value={${receiver}.field}/>
      }`,
            { reactiveProps },
          ),
        ).toThrow(
          expect.objectContaining({
            diagnostic: expect.objectContaining({
              code: tag === 'Field' ? 'BINGO_COMPONENT_BINDING' : 'BINGO_PROP_BINDING',
            }),
          }),
        )
      }
    },
  )

  it('keeps signal selectors live across namespace imports, aliases and type assertions', async () => {
    const state: { replace?: (v: string) => void } = {}
    const { host, stop } = mountSource(
      `
      import * as bx from 'bingox'
      import {createContext} from 'bingox/components'
      const Key=createContext('-')
      const initial=bx.signal('A') as {value:string}
      const one=initial!
      const two=(one satisfies {value:string})
      const mirror=bx.computed(()=>two.value)
      state.replace=next=>{initial.value=next}
      function Leaf(){const text=Key.use();return <i>{text}</i>}
      function First(){Key.provide((two as {value:string}).value); return <Leaf/>}
      function Second(){Key.provide(mirror!.value);return <Leaf/>}
      function App(){return <div><First/><Second/></div>}
    `,
      reactiveProps,
      state,
    )
    try {
      expect(host.textContent).toBe('AA')
      state.replace!('B')
      await runtime.nextTick()
      expect(host.textContent).toBe('BB')
    } finally {
      stop()
    }
  })

  it('preserves imperative insertion and releases the selected views exactly once', async () => {
    const stopped: string[] = []
    const state = { second: runtime.signal(false), stopped }
    const { host, stop } = mountSource(
      `
      import {onCleanup} from 'bingox'
      function First(){onCleanup(()=>state.stopped.push('A'));return <i>A</i>}
      function Second(){onCleanup(()=>state.stopped.push('B'));return <b>B</b>}
      function Panel(props){
        const panel=<props.View/>
        const root=document.createElement('section')
        root.appendChild(panel)
        root.appendChild(<props.View/>)
        const make=()=> <props.View/>
        root.appendChild(make())
        function create(){return <props.View/>}
        root.appendChild(create())
        return root
      }
      function App(){return <Panel View={state.second.value?Second:First}/>}
    `,
      reactiveProps,
      state,
    )
    const section = host.querySelector('section')!
    try {
      expect(section.textContent).toBe('AAAA')
      state.second.value = true
      await runtime.nextTick()
      expect(section.textContent).toBe('BBBB')
      expect(stopped).toEqual(['A', 'A', 'A', 'A'])
    } finally {
      stop()
    }
    state.second.value = false
    await runtime.nextTick()
    expect(stopped).toEqual(['A', 'A', 'A', 'A', 'B', 'B', 'B', 'B'])
    expect(host.childNodes).toHaveLength(0)
    expect(section.textContent).toBe('BBBB')
  })
})

it('does not defer unknown getters or calls when linking context inputs', () => {
  for (const setup of [
    'const source=service.signal(0)',
    'const source=makeSignal()',
    'const source=bx.reactive({value:1})',
    'let source=bx.signal(0);source=other',
    'const a=b;const b=a;const source=a',
  ]) {
    const { code } = compile(`
      import * as bx from 'bingox'
      import {createContext} from 'bingox/components'
      const Key=createContext(0)
      ${setup}
      function App(){Key.provide(source.value);return <i/>}
    `)
    expect(code).not.toContain('__bingoxLive')
  }
})

it('keeps dynamic selectors lazy in server and hydration output', () => {
  for (const mode of [{ server: true }, { hydrate: true }]) {
    const { code } = compile(
      'function App(p){const panel=<p.View/>;return <div>{panel}</div>}',
      mode,
    )
    expect(code).toContain('const panel = () =>')
    expect(code).not.toContain('_bg_fragment')
  }
})
