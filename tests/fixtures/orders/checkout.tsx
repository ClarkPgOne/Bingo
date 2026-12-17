import { derived, onCleanup, For } from 'bingox'
import {
  createRef,
  emit,
  expose,
  Slot,
  type ModelProps,
  type WithRef,
  type Slots,
} from 'bingox/components'
import { ErrorBoundary } from 'bingox/errors'
import { session, UnitPrice, inventory } from './state'

type Contact = { clear(): void }
type ContactProps = ModelProps<'value', string> &
  WithRef<Contact> & { slots: Slots<'summary', string> }
function Customer({ value, slots }: ContactProps) {
  expose<Contact>({ clear: () => emit('update:value', '') })
  return (
    <div>
      <input
        required
        name="customer"
        id="customer"
        value={value}
        onInput={(e) => emit('update:value', e.currentTarget.value)}
      />
      <Slot slots={slots} name="summary" data={value} />
    </div>
  )
}
function Estimate({ quantity }: { quantity: number }) {
  const price = UnitPrice.use()
  const request = UnitPrice.useSetter()
  return (
    <div>
      <output id="due">{price * quantity}</output>
      <button id="contract" type="button" onClick={() => request(1000)}>
        Apply contract
      </button>
    </div>
  )
}
function Metadata({ value }: { value: string }) {
  return <i id="meta">{JSON.parse(value).department}</i>
}
export default function Checkout() {
  const token = crypto.randomUUID()
  const ref = createRef<Contact>()
  let customer = ''
  let quantity = 1
  let lastInput = 0
  let delivery = ''
  let labels = ['fragile']
  let metadata = '{"department":"Retail"}'
  let status = 'Ready'
  let working = false
  let complete = false
  let choices: string[] = []
  const controller = new AbortController()
  onCleanup(() => controller.abort())
  const allowed = derived(
    () => quantity > 0 && Number.isInteger(quantity) && !!customer.trim() && !working && !complete,
  )
  const price = UnitPrice.use()
  fetch('/api/delivery', { signal: controller.signal })
    .then((r) => r.json())
    .then((list) => {
      choices = list
    })
    .catch((e) => {
      if (!controller.signal.aborted) throw e
    })
  async function save(form: HTMLFormElement) {
    if (!allowed) return
    working = true
    status = 'Saving'
    const fields = new FormData(form)
    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        token,
        customer,
        units: quantity,
        amount: quantity * price,
        delivery: fields.get('delivery'),
        labels: labels.join(','),
      }),
      signal: controller.signal,
    })
    const result = await response.json()
    await inventory()
    working = false
    if (!response.ok) {
      status = result.error
      return
    }
    status = 'Saved ' + result.id
    complete = true
    session.patch({ dirty: false })
  }
  return (
    <form
      id="checkout"
      onInput={() => session.patch({ dirty: true })}
      onSubmit={(e) => {
        e.preventDefault()
        void save(e.currentTarget)
      }}
    >
      <Customer
        ref={ref}
        bind:value={customer}
        slots={{ summary: (v) => <b id="summary">{v}</b> }}
      />
      <button id="clear" type="button" onClick={() => ref.current?.clear()}>
        Clear
      </button>
      <input
        id="units"
        type="number"
        min="1"
        onInput={() => {
          lastInput = quantity
        }}
        bind:value={quantity}
      />
      <span id="observed">{lastInput}</span>
      <select id="delivery" name="delivery" bind:value={delivery}>
        <For each={choices} by={(x) => x}>
          {(x) => <option value={x()}>{x() || 'Pickup'}</option>}
        </For>
      </select>
      <select id="labels" multiple bind:values={labels}>
        <option value="fragile">Fragile</option>
        <option value="gift">Gift</option>
      </select>
      <Estimate quantity={quantity} />
      <input id="metadata" bind:committed={metadata} />
      <ErrorBoundary
        fallback={(_, retry) => (
          <button id="repair" type="button" onClick={retry}>
            Retry metadata
          </button>
        )}
      >
        <Metadata value={metadata} />
      </ErrorBoundary>
      <button id="place" disabled={!allowed}>
        Place order
      </button>
      <p id="status">{status}</p>
    </form>
  )
}
