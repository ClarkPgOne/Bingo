import { describe, expect, it, vi } from 'vitest'
import { compile, type CompileOptions } from '@bingox/compiler'
import { transpileModule, ModuleKind, ScriptTarget } from 'typescript'
import * as core from 'bingox'
import * as hydration from 'bingox/hydrate'
import * as server from 'bingox/server'

const source = `
  function A(){return <i>A</i>}
  function B(){return <b>B</b>}
  function Fixed(props){
    const view = <props.View/>
    return <section>{state.open.value && view}</section>
  }
  function Changing(props){
    const view = <props.View/> as JSX.Element
    const alias = view!
    return <article>{state.open.value ? [alias] : null}</article>
  }
  function Deferred(props){
    const view = <props.View/>
    return () => state.open.value && view
  }
  function App(){
    return <main>
      <Fixed View={A}/>
      <Changing View={state.other.value ? B : A}/>
      <Deferred View={A}/>
    </main>
  }
`
const modules = { bingox: core, 'bingox/hydrate': hydration, 'bingox/server': server }

function page(options: CompileOptions, state: unknown): () => core.Child {
  const { code } = compile(source, options)
  const js = transpileModule(code, {
    compilerOptions: { module: ModuleKind.CommonJS, target: ScriptTarget.ES2022 },
  }).outputText
  return new Function('exports', 'require', 'state', js + '\nreturn App')(
    {},
    (name: keyof typeof modules) => modules[name],
    state,
  )
}

describe.each([true, false])('saved views with reactiveProps=%s', (reactiveProps) => {
  it.each([false, true])('reopens fixed and changing views with hydrate=%s', async (hydrate) => {
    const state = { open: core.signal(true), other: core.signal(false) }
    const host = document.createElement('div')
    const onMismatch = vi.fn()
    if (hydrate)
      host.innerHTML = server.renderToString(page({ reactiveProps, server: true }, state))
    const original = host.firstElementChild
    const app = page({ reactiveProps, hydrate }, state)
    const stop = hydrate ? hydration.hydrate(app, host, { onMismatch }) : core.mount(app, host)
    try {
      expect(onMismatch).not.toHaveBeenCalled()
      if (hydrate) expect(host.firstElementChild).toBe(original)
      expect(host.textContent).toBe('AAA')
      for (let i = 0; i < 3; i++) {
        state.open.value = false
        await core.nextTick()
        expect(host.textContent).toBe('')
        state.other.value = !state.other.value
        await core.nextTick()
        expect(host.textContent).toBe('')
        state.open.value = true
        await core.nextTick()
        expect(host.textContent).toBe(state.other.value ? 'ABA' : 'AAA')
      }
      state.other.value = false
      await core.nextTick()
      expect(host.textContent).toBe('AAA')
    } finally {
      stop()
    }
    expect(host.childNodes).toHaveLength(0)
  })

  it('keeps a DOM node when a saved view also escapes rendering', () => {
    for (const use of ['consume(view)', 'const child = <Card node={view}/>', 'view.cloneNode()']) {
      const { code } = compile(
        `
        function Panel(props){
          const view = <props.View/>
          ${use}
          return <section>{view}</section>
        }
      `,
        { reactiveProps },
      )
      expect(code).toContain('const view = _bg_fragment(')
    }
  })
})
