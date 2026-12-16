import { For } from 'bingox'
import { stock, track, Zone } from './warehouse.js'

const products = Array.from({ length: 2048 }, (_, id) => 'SKU-' + id)

function Product({ sku }: { sku: string }) {
  track('rows')
  return (
    <li>
      {sku}
      {sku === 'SKU-17' ? ' ' + stock.state.name : ''}
    </li>
  )
}

export default function Inventory() {
  const change = Zone.useSetter()
  let items = products
  return (
    <section>
      <button id="south" onClick={() => change('South')}>
        South
      </button>
      <button id="reverse" onClick={() => (items = items.slice().reverse())}>
        Reverse
      </button>
      <ul>
        <For each={items} by={(sku) => sku}>
          {(sku) => <Product sku={sku()} />}
        </For>
      </ul>
    </section>
  )
}
