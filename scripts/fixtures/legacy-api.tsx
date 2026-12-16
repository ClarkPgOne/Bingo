// This consumer must type-check unchanged against both the 1.0.0 and candidate archives.
import {
  For,
  computed,
  createRoot,
  effect,
  lazy,
  mount,
  nextTick,
  signal,
  untrack,
  type Component,
  type ReadonlySignal,
  type Signal,
} from 'bingox'
import { createRouter, type RouteTree } from '@bingox/router'
import { createStore, deepSignal } from '@bingox/store'
import { reactive } from '@bingox/store/debug'
import { trace, signal as namedSignal } from 'bingox/debug'
import { connectDevtools } from 'bingox/devtools'
import { embed, type Embedded } from 'bingox/embed'
import { formElement } from 'bingox/forms'
import { activateWhenVisible } from 'bingox/island'
import { scheduleFrames } from 'bingox/frame'
import { hydrate } from 'bingox/hydrate'
import { renderToStringAsync } from 'bingox/server'
import bingox from '@bingox/vite-plugin'

const count: Signal<number> = signal(1)
const total: ReadonlySignal<number> = computed(() => count.value * 2)
// @ts-expect-error Derived cells are read-only.
total.value++
const stop: () => void = createRoot((dispose) => {
  effect(() => untrack((previous) => previous + 1, count.value))
  return dispose
})
const tick: Promise<void> = nextTick()
const rows = deepSignal([{ id: 1, text: 'Inbox' }])
const filters = createStore({ name: '', active: false })
filters.patch({ active: true })
// @ts-expect-error A patch must keep the original property type.
filters.patch({ name: 1 })

const Field: Component<{ value: string; onUpdateValue(next: string): void }> = (props) => (
  <input value={props.value} onInput={(event) => props.onUpdateValue(event.currentTarget.value)} />
)
function App() {
  return (
    <main>
      <Field value={filters.state.name} onUpdateValue={(name) => filters.patch({ name })} />
      <For each={rows.value} by={(item) => item.id}>
        {(row, index) => (
          <p>
            {index() + 1} {row().text}
          </p>
        )}
      </For>
    </main>
  )
}
const input: HTMLElement = formElement('input', { 'bind:checked': signal(false) }, [])
const container: Embedded<{ model: string }> = embed(
  ({ model }: { model: string }) => model,
  input,
  { model: 'Draft' },
)
const island: Promise<'active' | 'disposed'> = activateWhenVisible(
  input,
  async () => ({
    default: (host) => mount(App, host),
  }),
  { replay: true },
).ready
const debug: Signal<number> = trace(() => namedSignal(0, 'items'), connectDevtools('cart'))
const tracked: number = reactive({ value: debug.value }, 'inventory').value
const page = lazy(async () => ({ default: App }))
const routes: RouteTree = { '/': page }
const sync: boolean = createRouter(routes, { beforeEach: () => true }).navigate('/')
const ready: Promise<boolean> = createRouter(routes, { beforeEach: async () => true }).ready
const unmount: () => void = mount(App, '#app')
const html: Promise<string> = renderToStringAsync(App, { keyed: true })
const dispose: () => void = hydrate(App, '#app', { onMismatch: (issue) => issue.kind })
const work: Promise<'completed' | 'cancelled'> = scheduleFrames(10, (i) => i.toFixed()).done
bingox({ automatic: true, hot: true, hydrate: (file) => file.endsWith('.client.tsx') })
