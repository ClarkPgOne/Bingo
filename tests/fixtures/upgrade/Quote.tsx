import { action } from 'bingox/async'
import { sumBy } from 'bingox/compute'
import { queryParam } from 'bingox/forms'
import { Remember, remember } from 'bingox/memory'

// Compile the exact same 1.2 editor on the published, upgraded and restored starters.
function Draft() {
  let lines = remember([
    { units: 1, cents: 200 },
    { units: 1, cents: 75 },
  ])
  let note = remember('')
  const total = sumBy(lines, (line) => line.units * line.cents)
  const save = action(async () => note + ' / ' + total)
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <input aria-label="Quote units" bind:number={lines[0].units} min="1" max="4" step="1" />
      <input aria-label="Quote price" bind:money={lines[0].cents} />
      <input aria-label="Quote note" bind:value={note} debounce={60000} />
      <button type="submit">Save quote</button>
      <p>Quote total: {total}</p>
      <p>Saved quote: {save.data ?? 'none'}</p>
    </form>
  )
}

export function Quote() {
  let account = 'one'
  let search = queryParam('item', '')
  return (
    <section>
      <input aria-label="Quote search" bind:value={search} />
      <button onClick={() => (account = account === 'one' ? 'two' : 'one')}>
        Switch quote account
      </button>
      <Remember id="quote" account={account} version={1}>
        <Draft />
      </Remember>
    </section>
  )
}
