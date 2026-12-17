import { expect, it, vi } from 'vitest'
import { For, createRoot, effect, mount, nextTick, signal, type Child } from 'bingox'
import {
  createContext,
  provide,
  inject,
  createRef,
  expose,
  emit,
  emit as dispatch,
  Slot,
  type ModelProps,
  type WithRef,
  type EventProps,
  type Slots,
} from 'bingox/components'
import { compile } from '@bingox/compiler'

type Counter = { add(n: number): void }
type Props = ModelProps<'value', number> &
  EventProps<{ change: [number, string] }> &
  WithRef<Counter> & { label?: string }

function Stepper({ value, label = 'Quantity' }: Props) {
  function add(n: number) {
    const next = value + n
    emit('update:value', next)
    dispatch('change', next, label)
  }
  expose({ add })
  return (
    <button onClick={() => add(1)}>
      {label} {value}
    </button>
  )
}

it('connects model updates, live props, custom events and a public handle', async () => {
  const log = vi.fn()
  const api = createRef<Counter>()
  const host = document.createElement('main')
  const visible = signal(true)
  const label = signal<string | undefined>(undefined)
  function App() {
    let count = 2
    return (
      <section>
        {visible.value && (
          <Stepper label={label.value} bind:value={count} ref={api} onChange={log} />
        )}
        <output>{count * 2}</output>
      </section>
    )
  }
  const stop = mount(App, host)
  expect(Object.keys(api.current!)).toEqual(['add'])
  const button = host.querySelector('button')!
  expect(button.textContent).toBe('Quantity 2')
  button.click()
  await nextTick()
  expect(log).toHaveBeenCalledWith(3, 'Quantity')
  label.value = 'Tickets'
  api.current!.add(5)
  await nextTick()
  expect(log).toHaveBeenCalledWith(8, 'Tickets')
  expect(button.textContent).toBe('Tickets 8')
  expect(host.querySelector('output')!.textContent).toBe('16')
  visible.value = false
  await nextTick()
  expect(api.current).toBeNull()
  visible.value = true
  await nextTick()
  expect(api.current).toBeTruthy()
  stop()
  expect(api.current).toBeNull()
})

it('resolves the latest callback after an await even when props are shadowed', async () => {
  const host = document.createElement('main')
  const first = vi.fn()
  const last = vi.fn()
  const listener = signal(first)
  function Action(props: { onSave?: (s: string) => void }) {
    async function save(props: string) {
      await Promise.resolve()
      emit('save', props)
    }
    return <button onClick={() => save('new')}>Save</button>
  }
  const stop = mount(() => <Action onSave={listener.value} />, host)
  host.querySelector('button')!.click()
  listener.value = last
  await Promise.resolve()
  expect(last).toHaveBeenCalledWith('new')
  expect(first).not.toHaveBeenCalled()
  stop()
})

it('supports components with no parameter and clears callback refs on failure and disposal', () => {
  const ref = vi.fn()
  function Box() {
    expose({ focus: () => 123 })
    return <div />
  }
  const host = document.createElement('main')
  const stop = mount(() => <Box ref={ref} />, host)
  expect(ref.mock.calls[0][0].focus()).toBe(123)
  stop()
  expect(ref.mock.calls[1]).toEqual([null])
  function Bad(): never {
    expose({ bad: true })
    throw Error('failed')
  }
  expect(() => mount(() => <Bad ref={ref} />, host)).toThrow('failed')
  expect(ref).toHaveBeenLastCalledWith(null)
})

it('preserves another live instance when an older owner is released', () => {
  const api = createRef<Counter>()
  const a = mount(
    () => <Stepper value={0} onUpdateValue={() => {}} ref={api} />,
    document.createElement('div'),
  )
  const b = mount(
    () => <Stepper value={1} onUpdateValue={() => {}} ref={api} />,
    document.createElement('div'),
  )
  const active = api.current
  a()
  expect(api.current).toBe(active)
  b()
  expect(api.current).toBeNull()
})

it('keeps providers local to a subtree, even on remount and when adding rows later', async () => {
  const Theme = createContext('light')
  const visible = signal(false)
  const rows = signal([1])
  const host = document.createElement('main')
  function Leaf() {
    const theme = inject(Theme)
    return <b>{theme}</b>
  }
  function Inner(props: { children?: Child }) {
    provide(Theme, 'inner')
    return <div>{props.children}</div>
  }
  function Page() {
    provide(Theme, 'page')
    return (
      <main>
        <Inner>
          <Leaf />
          {visible.value && <Leaf />}
          <For each={rows.value} by={(n) => n}>
            {() => <Leaf />}
          </For>
        </Inner>
        <Leaf />
      </main>
    )
  }
  const stop = mount(Page, host)
  expect(host.textContent).toBe('innerinnerpage')
  visible.value = true
  rows.value = [2, 1]
  await nextTick()
  expect(host.textContent).toBe('innerinnerinnerinnerpage')
  expect(inject(Theme)).toBe('light')
  stop()
})

it('isolates roots, inherits signal identities and restores context on errors', async () => {
  const Key = createContext(signal('fallback'))
  const shared = signal('one')
  expect(() => provide(Key, shared)).toThrow(/root/)
  const events: string[] = []
  const stop = createRoot((dispose) => {
    provide(Key, shared)
    provide('__proto__', 'safe')
    expect(inject('__proto__')).toBe('safe')
    expect(inject('missing', 42)).toBe(42)
    expect(() =>
      createRoot(() => {
        provide(Key, signal('other'))
        throw Error('expected')
      }),
    ).toThrow('expected')
    effect(() => {
      events.push(inject(Key).value)
    })
    return dispose
  })
  shared.value = 'two'
  await nextTick()
  expect(events).toEqual(['one', 'two'])
  stop()
  shared.value = 'three'
  await nextTick()
  expect(events).toHaveLength(2)
  expect(inject(Key).value).toBe('fallback')
})

it('renders named and scoped slots lazily, including empty output and reactive fallbacks', async () => {
  type PanelProps = { slots?: Slots<'header' | 'footer', number>; children?: Child }
  function Panel(props: PanelProps) {
    let n = 1
    return (
      <main>
        <Slot slots={props.slots} name="header" data={n}>
          Missing
        </Slot>
        <button onClick={() => n++}>{props.children}</button>
        <Slot slots={props.slots} name="footer" data={n}>
          Fallback
        </Slot>
      </main>
    )
  }
  const host = document.createElement('div')
  const present = signal(true)
  const stop = mount(
    () => (
      <Panel
        slots={
          present.value
            ? {
                header: (amount) => <strong>{amount}</strong>,
                footer: () => null,
              }
            : undefined
        }
      >
        Add
      </Panel>
    ),
    host,
  )
  expect(host.textContent).toBe('1Add')
  host.querySelector('button')!.click()
  await nextTick()
  expect(host.textContent).toBe('2Add')
  present.value = false
  await nextTick()
  expect(host.textContent).toBe('MissingAddFallback')
  stop()
})

it('rejects invalid macro locations and keeps locally shadowed functions unchanged', () => {
  expect(() =>
    compile('function Editor(props){return <input bind:value={props.value} />}'),
  ).toThrow(/read-only/)
  const start = "import { emit, expose } from 'bingox/components'; "
  for (const source of [
    "emit('save')",
    'function View(){ return () => expose({}) }',
    'function View(){ expose({}); expose({}) }',
  ]) {
    expect(() => compile(start + source)).toThrow(/component|expose/)
  }
  expect(compile(start + "function Form(emit){emit('save')}").code).toContain("emit('save')")
})

it('never subscribes an emitting effect to the listener or the listener body', async () => {
  const first = vi.fn()
  const last = vi.fn()
  const trigger = signal(0)
  const other = signal(0)
  const selected = signal(first)
  function Notify(props: EventProps<{ save: [number] }>) {
    effect(() => emit<{ save: [number] }>('save', trigger.value))
    return <span />
  }
  const stop = mount(() => <Notify onSave={selected.value} />, document.createElement('main'))
  selected.value = last
  last.mockImplementation(() => other.value)
  await nextTick()
  expect(last).not.toHaveBeenCalled()
  trigger.value++
  await nextTick()
  other.value++
  await nextTick()
  expect(first).toHaveBeenCalledTimes(1)
  expect(last).toHaveBeenCalledTimes(1)
  stop()
})

it('reconnects a ref when the target changes without remounting the child', async () => {
  const left = createRef<Counter>()
  const right = createRef<Counter>()
  const swap = signal(false)
  const stop = mount(
    () => <Stepper ref={swap.value ? right : left} value={1} onUpdateValue={() => {}} />,
    document.createElement('main'),
  )
  const old = left.current
  swap.value = true
  await nextTick()
  expect(left.current).toBeNull()
  expect(right.current).toBe(old)
  stop()
  expect(right.current).toBeNull()
})

it('keeps automatic calculations from destructured model props live when using emit', async () => {
  function Amount({ count = 1 }: { count?: number; onChange?: () => void }) {
    'use bingox'
    const doubled = count * 2
    return <button onClick={() => emit('change')}>{doubled}</button>
  }
  const count = signal<number | undefined>(undefined)
  const host = document.createElement('div')
  const stop = mount(() => <Amount count={count.value} onChange={() => (count.value = 4)} />, host)
  expect(host.textContent).toBe('2')
  host.querySelector('button')!.click()
  await nextTick()
  expect(host.textContent).toBe('8')
  stop()
})
it('does not move side-effecting parameter defaults into a different lexical scope', () => {
  const source = `import {emit} from 'bingox/components'
    const fallback = 2
    function Child({ count = fallback }) {
      const fallback = 8
      return <button onClick={()=>emit('save')}>{count}</button>
    }`
  for (const server of [true, false]) {
    expect(() => compile(source, { server })).toThrow(/component macros/)
  }
})

it('keeps the active callback ref when a keyed editor replaces its predecessor', async () => {
  const host = document.createElement('main')
  const ids = signal([1])
  const calls: (number | null)[] = []
  const assign = (handle: { id: number } | null) => calls.push(handle?.id ?? null)
  function Editor({ id }: WithRef<{ id: number }> & { id: number }) {
    expose({ id })
    return <div>{id}</div>
  }
  const dispose = mount(
    () => (
      <For each={ids.value} by={(id) => id}>
        {(id) => <Editor id={id()} ref={assign} />}
      </For>
    ),
    host,
  )
  ids.value = [2]
  await nextTick()
  expect(host.textContent).toBe('2')
  expect(calls).toEqual([1, 2])
  dispose()
  expect(calls).toEqual([1, 2, null])
})
