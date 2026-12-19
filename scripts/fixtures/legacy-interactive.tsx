// Compile unchanged against the published 1.2 declarations and later releases.
import type { ReadonlySignal } from 'bingox'
import { action, type Action, type ActionContext, type ActionMode } from 'bingox/async'
import { avgBy, countBy, groupBy, sumBy } from 'bingox/compute'
import { defineBinding, queryParam, type InputBinding } from 'bingox/forms'
import { Remember, remember, type RememberOptions, type RememberProps } from 'bingox/memory'

type Line = { price: number; tag: string }
const options: RememberOptions = { account: 'demo', storage: 'session', ttl: '1h' }
const codec: InputBinding<number> = defineBinding({ format: String, parse: Number })
const lines: Line[] = [{ price: 2, tag: 'in stock' }]
const average: ReadonlySignal<number> = avgBy.track(
  () => lines,
  (row) => row.price,
)
const groups: ReadonlySignal<ReadonlyMap<string, readonly Line[]>> = groupBy.track(
  () => lines,
  (row) => row.tag,
)
const count: ReadonlySignal<number> = countBy.track(
  () => lines,
  (row) => row.price > 0,
)
// @ts-expect-error Aggregates are read-only.
average.value = 3

export function Quote() {
  let note = remember('', options)
  let page = queryParam('page', 1)
  let price = 10
  const total = sumBy(lines, (row) => row.price)
  const mode: ActionMode = 'latest'
  const save: Action<[number], number> = action(
    async function (this: ActionContext, value: number) {
      const signal: AbortSignal = this.signal
      return value
    },
    { mode },
  )
  const retry: Promise<number | undefined> = save.retry()
  // @ts-expect-error Save requires a numeric value.
  save(note)
  return (
    <form>
      <input bind:money={price} currency="USD" />
      <input bind:number={page} />
      <input bind:value={note} debounce={25} />
      <button onClick={() => void save(total)}>Save</button>
    </form>
  )
}

const props: RememberProps = { id: 'quote', include: ['note'], children: <Quote /> }
Remember(props)
