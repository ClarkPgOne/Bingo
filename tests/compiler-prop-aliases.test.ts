import { describe, expect, it, vi } from 'vitest'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { compile } from '@bingox/compiler'
import * as runtime from 'bingox'
import * as components from 'bingox/components'
import * as client from 'bingox/hydrate'
import * as server from 'bingox/server'

function panel(
  parameter: string,
  state: unknown,
  reactiveProps: boolean,
  mode: 'client' | 'server' | 'hydrate',
) {
  const { code } = compile(
    `
    import { createContext } from 'bingox/components'
    const Key = createContext('-')
    function Leaf(){ const name = Key.use(); return <span>{name}</span> }
    function A(){ return <i>A</i> }
    function B(){ return <b>B</b> }
    function Panel(${parameter}) {
      const first = props as Props
      const copy = (first! satisfies Props)
      const snapshot = copy.label
      Key.provide((copy as Props).label)
      return <section><Leaf/><copy.View/>{snapshot}</section>
    }
    function App(){return <Panel label={state.label.value} View={state.alt.value ? B : A}/>}
    `,
    { reactiveProps, server: mode === 'server', hydrate: mode === 'hydrate' },
  )
  const modules = {
    bingox: runtime,
    'bingox/components': components,
    'bingox/hydrate': client,
    'bingox/server': server,
  }
  const js = transpileModule(code, {
    compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
  }).outputText
  return new Function('exports', 'require', 'state', js + '\nreturn App')(
    {},
    (id: keyof typeof modules) => modules[id],
    state,
  )
}

const cases = [true, false].flatMap((reactiveProps) =>
  ['props', 'props: Props = {}'].map((parameter) => ({ reactiveProps, parameter })),
)
describe.each(cases)('$parameter, reactiveProps=$reactiveProps', ({ reactiveProps, parameter }) => {
  it.each(['client', 'hydrate'] as const)(
    'keeps provider and view live in %s mode',
    async (mode) => {
      const host = document.createElement('main')
      const state = { label: runtime.signal('1'), alt: runtime.signal(false) }
      if (mode === 'hydrate')
        host.innerHTML = server.renderToString(panel(parameter, state, reactiveProps, 'server'))
      const original = host.querySelector('i')
      const onMismatch = vi.fn()
      const app = panel(parameter, state, reactiveProps, mode)
      const stop =
        mode === 'client' ? runtime.mount(app, host) : client.hydrate(app, host, { onMismatch })
      try {
        expect(onMismatch).not.toHaveBeenCalled()
        expect(host.textContent).toBe('1A1')
        const view = host.querySelector('i')
        if (mode === 'hydrate') expect(view).toBe(original)
        state.label.value = '2'
        await runtime.nextTick()
        expect(host.textContent).toBe('2A1')
        expect(host.querySelector('i')).toBe(view)
        state.alt.value = true
        await runtime.nextTick()
        expect(host.textContent).toBe('2B1')
      } finally {
        stop()
      }
    },
  )

  it.each(['input', 'Field'])('rejects writes through aliases on %s', (tag) => {
    for (const target of ['props.name', 'first.name', "(copy as Props)['name']"]) {
      expect(() =>
        compile(
          `function Editor(${parameter}){
        const first = props
        const copy = first!
        return <${tag} bind:value={${target}}/>
      }`,
          { reactiveProps },
        ),
      ).toThrow(
        expect.objectContaining({
          diagnostic: expect.objectContaining({
            code: tag === 'input' ? 'BINGO_PROP_BINDING' : 'BINGO_COMPONENT_BINDING',
          }),
        }),
      )
    }
  })

  it('allows nested writable signals, projected fields and shadowed parameters', () => {
    expect(() =>
      compile(
        `
      function Editor(${parameter}) {
        const first = props.model
        const second = first
        return <input bind:value={second.value}/>
      }
      function Child(${parameter}){
        const copy = props
        function field(copy){return <input bind:value={copy.value}/>}
        return <div><Field bind:value={copy.model.value}/>{field(copy.model)}</div>
      }
      function App(){
        const model = makeSignal()
        return <div><Editor model={model}/><Child model={model}/></div>
      }
    `,
        { reactiveProps },
      ),
    ).not.toThrow()
  })
})

it('allows writes to a signal destructured from a defaulted parameter', () => {
  const source = 'function Field({model} = {}) {return <input bind:value={model.value}/>}'
  expect(() => compile(source)).not.toThrow()
})
