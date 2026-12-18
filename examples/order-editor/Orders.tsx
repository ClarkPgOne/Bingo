import { action } from 'bingox/async'
import { sumBy } from 'bingox/compute'
import { queryParam } from 'bingox/forms'
import { Remember, remember } from 'bingox/memory'

const dollars = (cents: number) => '$' + (cents / 100).toFixed(2)

function Editor(props: { account: string; order: string }) {
  const account = props.account
  const order = props.order
  let lines = remember([
    { name: 'Prints', units: 2, cents: 1250 },
    { name: 'Frames', units: 1, cents: 500 },
  ])
  let note = remember('')
  const total = sumBy(lines, (line) => line.units * line.cents)
  const save = action(async function () {
    const amount = total
    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ account, order, lines, note }),
      signal: this.signal,
    })
    if (!response.ok) throw new Error('Save failed')
    return dollars(amount)
  })

  return (
    <form
      aria-label="Print order"
      onSubmit={(event) => {
        event.preventDefault()
        // Props can change before Remember disposes this form.
        if (props.account !== account || props.order !== order) return
        if (save.error != null) void save.retry()
        else void save()
      }}
    >
      <fieldset disabled={save.pending}>
        <legend>Items</legend>
        <label>
          Print quantity
          <input inputmode="numeric" bind:number={lines[0].units} min="1" max="999" step="1" />
        </label>
        <label>
          Price per print
          <input
            inputmode="decimal"
            bind:money={lines[0].cents}
            currency="USD"
            min="1"
            max="999999"
          />
        </label>
        <label>
          Frame quantity at $5 each
          <input inputmode="numeric" bind:number={lines[1].units} min="0" max="999" step="1" />
        </label>
        <label>
          Delivery note
          <input bind:value={note} debounce={400} />
        </label>
      </fieldset>
      <output aria-label="Order total">{dollars(total)}</output>
      <button type="submit" disabled={save.pending} aria-busy={save.pending}>
        {save.pending ? 'Saving' : save.error != null ? 'Retry' : 'Save order'}
      </button>
      <span role="status">
        {save.error ? 'Could not save' : save.success ? 'Saved ' + save.data : ''}
      </span>
    </form>
  )
}

export default function Orders() {
  let account = 'North'
  let order = queryParam('order', 'A', { push: true })
  return (
    <main>
      <h1>
        {account} / Order {order}
      </h1>
      <button onClick={() => (account = account === 'North' ? 'South' : 'North')}>
        Switch account
      </button>
      <button onClick={() => (order = order === 'A' ? 'B' : 'A')}>Switch order</button>
      <Remember id={order} account={account} version={1} ttl="30m" storage="session">
        <Editor account={account} order={order} />
      </Remember>
    </main>
  )
}
