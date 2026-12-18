// Compile this consumer unchanged against published 1.1.0 and the packed candidate.
import { scopeContext, signal, type Child } from 'bingox'
import {
  Slot,
  createContext,
  createRef,
  emit,
  expose,
  inject,
  provide,
  traceContext,
  type ComponentRef,
  type Context,
  type ContextTraceEvent,
  type ContextValue,
  type EventProps,
  type ModelProps,
  type Ref,
  type Slots,
  type WithRef,
} from 'bingox/components'
import { ErrorBoundary, type ErrorBoundaryProps } from 'bingox/errors'
import bingox from '@bingox/vite-plugin'

interface Order {
  items: { units: number }[]
}
const OrderContext: Context<Order> = createContext<Order>({ items: [] })
const optional: Context<Order | undefined> = createContext<Order>()
const current = signal<Order>({ items: [{ units: 1 }] })
OrderContext.provide(current.value, (order) => (current.value = order))
const order: ContextValue<Order> = OrderContext.use()
// @ts-expect-error Nested fields in a consumer view are read-only.
OrderContext.use().items[0].units++
const setOrder: (next: Order) => void = OrderContext.useSetter()
// @ts-expect-error Write requests must match the provider's value type.
OrderContext.useSetter()({ items: [{ units: '2' }] })
provide(optional, current.value)
const initial: Order | undefined = inject(optional)
const stop: () => void = traceContext((event: ContextTraceEvent) => {
  const kind: 'provide' | 'consume' | 'setter' | 'update' = event.kind
  const provider: number = event.provider
})

type Handle = { focus(): void }
type Events = { save: [number]; 'update:units': [number] }
type Props = ModelProps<'units', number> &
  EventProps<Events> &
  WithRef<Handle> & {
    slots?: Slots<'label', number>
  }
function Editor(props: Props) {
  const field = createRef<HTMLInputElement>()
  expose<Handle>({ focus: () => field.current?.focus() })
  // @ts-expect-error The parent owns the model.
  props.units++
  // @ts-expect-error The declared event payload is numeric.
  emit<Events>('save', '2')
  return (
    <section>
      <input ref={(el) => (field.current = el)} value={props.units} />
      <Slot name="label" slots={props.slots} data={props.units} />
      <button onClick={() => emit<Events>('update:units', props.units + 1)}>Add</button>
      <button onClick={() => emit<Events>('save', props.units)}>Save</button>
    </section>
  )
}
const editor: Ref<Handle> = createRef<Handle>()
const onEditor: ComponentRef<Handle> = (value) => (editor.current = value)
// @ts-expect-error A ref can be null before mounting or after disposal.
editor.current.focus()
const fallback: ErrorBoundaryProps['fallback'] = (error, retry) => (
  <button onClick={retry}>{String(error)}</button>
)
const view: Child = (
  <ErrorBoundary fallback={fallback}>
    <Editor
      ref={onEditor}
      units={order.items[0].units}
      onUpdateUnits={(units) => setOrder({ items: [{ units }] })}
      onSave={(units) => units.toFixed()}
      slots={{ label: (units) => units.toFixed() }}
    />
  </ErrorBoundary>
)
bingox({ reactiveProps: false })
bingox({ reactiveProps: true })

// @ts-expect-error Draft hooks are private and absent from the public context type.
scopeContext()?.remember
