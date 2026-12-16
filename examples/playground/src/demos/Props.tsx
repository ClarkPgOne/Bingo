import {
  createContext,
  createRef,
  emit,
  expose,
  Slot,
  traceContext,
  type EventProps,
  type ModelProps,
  type Slots,
  type WithRef,
} from 'bingox/components'

const TicketPrice = createContext(12)
type Handle = { reset(): void }
type Events = { change: [count: number] }
type PickerProps = ModelProps<'value', number> &
  WithRef<Handle> &
  EventProps<Events> & {
    label?: string
    slots?: Slots<'summary', number>
  }

function Picker({ value, label = 'Seats', slots }: PickerProps) {
  function select(count: number) {
    emit('update:value', count)
    emit<Events>('change', count)
  }
  expose<Handle>({ reset: () => select(1) })

  return (
    <div class="ticket-picker">
      <div class="cart-actions">
        <strong>{label}</strong>
        <button aria-label="Remove seat" disabled={value === 1} onClick={() => select(value - 1)}>
          −
        </button>
        <output aria-label="Seats selected">{value}</output>
        <button aria-label="Add seat" disabled={value === 8} onClick={() => select(value + 1)}>
          +
        </button>
      </div>
      <Slot name="summary" slots={slots} data={value}>
        Choose up to 8 seats
      </Slot>
    </div>
  )
}

function Price(props: { count: number }) {
  const unit = TicketPrice.use()
  const setPrice = TicketPrice.useSetter()
  return (
    <div class="ticket-price">
      <span>
        {props.count} × ${unit} per seat
      </span>
      <label>
        <input
          type="checkbox"
          checked={unit === 12}
          onChange={(event) => setPrice(event.currentTarget.checked ? 12 : 18)}
        />
        Save $6 per seat
      </label>
    </div>
  )
}

export default function Props() {
  let seats = 1
  let message = 'Choose up to 8 seats'
  const picker = createRef<Handle>()
  let activity: string[] = []
  const actions = {
    provide: 'Props provided the price',
    consume: 'Price read the price',
    setter: 'Price requested write access',
    update: 'Price requested a change',
  }
  traceContext(({ kind, provider }) => {
    activity = [...activity, '#' + provider + ' · ' + actions[kind]].slice(-6)
  })
  let price = 18
  TicketPrice.provide(price, (next) => {
    price = next
  })

  return (
    <section class="cart-demo tickets" aria-label="Workshop tickets">
      <div class="cart-actions">
        <strong>Workshop tickets</strong>
        <button onClick={() => picker.current?.reset()}>Reset seats</button>
      </div>
      <Picker
        bind:value={seats}
        ref={picker}
        onChange={(n) => (message = n === 1 ? '1 seat selected' : n + ' seats selected')}
        slots={{ summary: (count) => <Price count={count} /> }}
      />
      <div class="cart-summary" aria-live="polite">
        <small>{message}</small>
        <strong>Total ${price * seats}</strong>
      </div>
      <details class="context-activity">
        <summary>Context activity</summary>
        <ol>
          {activity.map((entry) => (
            <li>{entry}</li>
          ))}
        </ol>
      </details>
    </section>
  )
}
