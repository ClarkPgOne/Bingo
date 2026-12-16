import { For, derived } from 'bingox'
import { createRouter } from '@bingox/router'
import { createStore, reactive } from '@bingox/store'

function Label(props: { text: string }) {
  // An explicit setup read remains a snapshot under both compilers.
  const initial = props.text
  const { text: label } = props
  const reminder = derived(() => 'Reminder: ' + label)
  return (
    <div>
      <output data-initial={initial}>{props.text}</output>
      <small>{reminder}</small>
    </div>
  )
}

function Seats({ quantity }: { quantity: number }) {
  'use bingox'
  const places = quantity * 2
  return <p>Seats: {places}</p>
}

// Keep this fixture on the public 1.0 APIs. Both compilers build identical input.
export function Orders() {
  const customer = createStore({ name: 'Guest' })
  const order = reactive({ item: { quantity: 1 } })
  const subtotal = derived(() => order.item.quantity * 5)
  let name = ''
  let rows = [
    { id: 'a', title: 'Paper' },
    { id: 'b', title: 'Ink' },
  ]
  const router = createRouter({
    '/': () => <p>All orders</p>,
    '/order/:id': (route) => (
      <p>
        Order {route.params.id} for {customer.state.name}
      </p>
    ),
  })
  return (
    <section>
      <input aria-label="Customer" bind:committed={name} />
      <button onClick={() => customer.patch({ name })}>Apply</button>
      <button onClick={() => order.item.quantity++}>Add unit</button>
      <Label text={customer.state.name + ' owes ' + subtotal} />
      <Seats quantity={order.item.quantity} />
      <button onClick={() => (rows = [...rows].reverse())}>Reverse</button>
      <ul>
        <For each={rows} by={(row) => row.id}>
          {(row) => <li>{row().title}</li>}
        </For>
      </ul>
      <button onClick={() => router.navigate('/order/42')}>Details</button>
      <button onClick={() => router.navigate('/')}>Back</button>
      <router.View />
    </section>
  )
}
