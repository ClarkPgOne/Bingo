import { expect, it } from 'vitest'
import { compile, toDiagnostic } from '@bingox/compiler'
import { mount, nextTick, signal } from 'bingox'
import { createRef, emit, expose, type ModelProps, type WithRef } from 'bingox/components'

interface FieldProps {
  value: string
  onUpdateValue: (text: string) => void
  visible: boolean
  onUpdateVisible: (visible: boolean) => void
}

function Field(props: FieldProps) {
  return (
    <div>
      <button onClick={() => props.onUpdateValue(props.value + '!')}>{props.value}</button>
      <button onClick={() => props.onUpdateVisible(!props.visible)}>
        {props.visible ? 'Hide' : 'Show'}
      </button>
    </div>
  )
}

it('updates multiple component models in both directions without remounting', async () => {
  const host = document.createElement('main')
  function App() {
    let text = 'A'
    let open = false
    return (
      <section>
        <Field bind:value={text} bind:visible={open} />
        <output>{open ? text : 'hidden'}</output>
        <button onClick={() => (text = 'B')}>Reset</button>
      </section>
    )
  }
  const dispose = mount(App, host)
  const [edit, toggle, reset] = host.querySelectorAll('button')
  const output = host.querySelector('output')!
  expect(output.textContent).toBe('hidden')
  toggle.click()
  edit.click()
  edit.click()
  await nextTick()
  expect(output.textContent).toBe('A!!')
  expect(toggle.textContent).toBe('Hide')
  expect(edit.textContent).toBe('A!!')
  reset.click()
  await nextTick()
  expect(edit.textContent).toBe('B')
  expect(output.textContent).toBe('B')
  expect(host.querySelector('button')).toBe(edit)
  dispose()
  expect(host.childNodes).toHaveLength(0)
})

it('resolves the current receiver for writes and allows ordinary props alongside a model', async () => {
  const host = document.createElement('main')
  const values = [signal('first'), signal('second')]
  const index = signal(0)
  const open = signal(false)
  const dispose = mount(
    () => (
      <Field
        bind:value={values[index.value].value}
        visible={open.value}
        onUpdateVisible={(next) => (open.value = next)}
      />
    ),
    host,
  )
  const [edit, toggle] = host.querySelectorAll('button')
  index.value = 1
  edit.click()
  toggle.click()
  await nextTick()
  expect(values[0].value).toBe('first')
  expect(values[1].value).toBe('second!')
  expect(edit.textContent).toBe('second!')
  expect(open.value).toBe(true)
  dispose()
  edit.click()
  expect(values[1].value).toBe('second!')
})

it('writes to a nested signal passed through a prop without assigning the prop itself', async () => {
  const state = signal('nested')
  function Wrapper(props: { model: typeof state }) {
    return <Field bind:value={props.model.value} visible={false} onUpdateVisible={() => {}} />
  }
  const host = document.createElement('main')
  const dispose = mount(() => <Wrapper model={state} />, host)
  const edit = host.querySelector('button')!
  edit.click()
  expect(state.value).toBe('nested!')
  state.value = 'changed'
  await nextTick()
  expect(edit.textContent).toBe('changed')
  dispose()
})

it('composes a typed model with destructured props, update events and an exposed method', async () => {
  type Handle = { clear(): void }
  type Props = ModelProps<'value', string> & WithRef<Handle>
  function Editor({ value }: Props) {
    expose({ clear: () => emit('update:value', '') })
    return <button onClick={() => emit('update:value', value + '!')}>{value}</button>
  }
  const host = document.createElement('main')
  const ref = createRef<Handle>()
  const state = signal('A')
  const dispose = mount(() => <Editor bind:value={state.value} ref={ref} />, host)
  const edit = host.querySelector('button')!
  edit.click()
  edit.click()
  await nextTick()
  expect(state.value).toBe('A!!')
  expect(edit.textContent).toBe('A!!')
  ref.current!.clear()
  await nextTick()
  expect(edit.textContent).toBe('')
  dispose()
  expect(ref.current).toBeNull()
})

it('supports custom model names and writes to reactive fields', async () => {
  function Editor(props: { pageSize: number; onUpdatePageSize: (value: number) => void }) {
    return (
      <button onClick={() => props.onUpdatePageSize(props.pageSize + 5)}>{props.pageSize}</button>
    )
  }
  function App() {
    'use bingox'
    const settings = { pageSize: 10 }
    return <Editor bind:pageSize={settings.pageSize} />
  }
  const host = document.createElement('main')
  const dispose = mount(App, host)
  const button = host.querySelector('button')!
  button.click()
  await nextTick()
  expect(button.textContent).toBe('15')
  dispose()
})

it.each([{}, { hot: true }, { hydrate: true }, { server: true }])(
  'uses the ordinary getter and event contract with %o',
  (options) => {
    const { code } = compile(
      'function App(){ let count = 0; return <UI.Field bind:count={count}/> }',
      options,
    )
    expect(code).toContain('get "count"()')
    expect(code).toContain('"onUpdateCount"')
    expect(code).toContain('count.value =')
    expect(code).not.toContain('bind:count')
  },
)

it.each([
  'bind:value={42}',
  'bind:value={fixed}',
  'bind:value={n + 1}',
  'bind:value={props.title}',
  'bind:value={x?.name}',
  'bind:key={n}',
  'bind:ref={n}',
  'bind:children={n}',
  'bind:value={n} value={n}',
  'value={n} bind:value={n}',
  'bind:value={n} onUpdateValue={noop}',
  'onUpdateValue={noop} bind:value={n}',
  'bind:value={n} bind:value={n}',
  'bind:pageSize={n} pageSize={n}',
  'onUpdatePageSize={noop} bind:pageSize={n}',
  'bind:pageSize={n} bind:onUpdatePageSize={n}',
])('rejects unsafe or conflicting model attributes: %s', (attrs) => {
  const source = 'function App(props){ const fixed = 0; let n = 1; return <Field ' + attrs + '/> }'
  const failure = captureFailure(source)
  expect(failure.code).toBe('BINGO_COMPONENT_BINDING')
  expect(failure.hint).toContain('writable')
})

it.each([
  "import { derived } from 'bingox'; function App(){const n = derived(() => 1); return <Field bind:value={n}/>}",
  "import { computed as calc } from 'bingox'; const n = calc(() => 1); function App(){return <Field bind:value={n.value}/>}",
  "import * as bx from 'bingox'; const n = bx.computed(() => 1); function App(){return <Field bind:value={n.value}/>}",
  "import { computed } from 'bingox'; function App(){return <Field bind:value={computed(() => 1).value}/>}",
  "function App(){'use bingox'; let n=0; const double=n*2; return <Field bind:value={double}/>}",
])('rejects a read-only calculation as a model target', (source) => {
  expect(captureFailure(source).code).toBe('BINGO_DERIVED_BINDING')
})

function captureFailure(source: string) {
  try {
    compile(source)
  } catch (error) {
    return toDiagnostic(error)
  }
  throw new Error('Expected compilation to fail')
}
