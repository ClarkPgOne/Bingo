import { action } from 'bingox/async'
import { sumBy } from 'bingox/compute'
import { remember } from 'bingox/memory'

const dollars = (cents: number) => '$' + (cents / 100).toFixed(2)

export default function Quote() {
  'use bingox'
  let lines = remember([
    { name: 'Posters', cents: 1250, units: 2 },
    { name: 'Cards', cents: 300, units: 5 },
  ])
  const total = sumBy(lines, (line) => line.cents * line.units)
  let form: HTMLFormElement
  const save = action(async function () {
    if (!form.reportValidity()) throw new Error('Check the highlighted field')
    const snapshot = JSON.stringify(lines)
    const amount = total
    // Simulate network latency while keeping the example entirely local.
    await new Promise((resolve) => setTimeout(resolve, 600))
    this.signal.throwIfAborted()
    sessionStorage.setItem('bingox:quote-demo', snapshot)
    return dollars(amount)
  })

  return (
    <form
      class="cart-demo quote-demo"
      aria-label="Print quote"
      ref={(node) => (form = node)}
      onSubmit={(event) => event.preventDefault()}
    >
      <div class="cart-actions">
        <strong>Print quote</strong>
        <button action={save} pending="Saving…">
          Save in tab
        </button>
      </div>
      <div class="cart-lines">
        <div class="quote-line">
          <small>Item</small>
          <small>Unit price</small>
          <small>Qty</small>
        </div>
        {lines.map((line) => (
          <div class="quote-line" key={line.name}>
            <span>{line.name}</span>
            <input
              aria-label={line.name + ' price'}
              inputmode="decimal"
              bind:money={line.cents}
              currency="USD"
              min="0"
            />
            <input
              aria-label={line.name + ' quantity'}
              inputmode="numeric"
              bind:number={line.units}
              min="1"
              max="999"
              step="1"
            />
          </div>
        ))}
      </div>
      <div class="cart-summary">
        <small role="status">
          {save.error
            ? 'Check values or storage'
            : save.success
              ? 'Saved ' + save.data
              : 'Switch tabs to test memory'}
        </small>
        <strong>{dollars(total)}</strong>
      </div>
    </form>
  )
}
