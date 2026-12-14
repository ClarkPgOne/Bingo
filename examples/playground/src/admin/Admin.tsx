import { For, derived } from '@bingo/core'
import { Icon } from '../ui'
import {
  catalog,
  detail,
  edit,
  finish,
  lowStock,
  money,
  place,
  product,
  reset,
  shop,
} from './store'
import './admin.css'

const glyphs = {
  book: 'M6 3h12a2 2 0 0 1 2 2v15H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3ZM3 17a3 3 0 0 1 3-3h14M8 3v11m4-7h4',
  note: 'M4 4h16v10l-6 6H4ZM14 20v-6h6M8 9h8m-8 4h2',
  pen: 'm4 15 11-11 5 5L9 20l-6 1 1-6Zm9-9 5 5M4 15l5 5m5 0h7',
}

function Item(props: { sku: string }) {
  const item = detail(props.sku)
  return (
    <div class="pt-item">
      <span class="pt-icon" style={{ color: item.color }}>
        <svg
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linejoin="round"
          stroke-linecap="round"
          aria-hidden="true"
        >
          <path d={glyphs[item.icon]} />
        </svg>
      </span>
      <div>
        <strong>{item.name}</strong>
        <small>{item.sku}</small>
      </div>
    </div>
  )
}

function Metrics() {
  const sales = derived(() =>
    shop.orders.reduce((n, o) => (o.status === 'Fulfilled' ? n + o.cents * o.qty : n), 0),
  )
  const open = derived(() => shop.orders.filter((o) => o.status === 'Open').length)
  const units = derived(() => shop.products.reduce((n, p) => n + p.stock, 0))
  const low = derived(() => shop.products.filter((p) => p.stock <= lowStock).length)
  return (
    <section class="pt-metrics" aria-label="Store totals">
      <a href="#/admin/orders?status=Fulfilled">
        <span>Fulfilled sales</span>
        <strong>{money(sales)}</strong>
      </a>
      <a href="#/admin/orders?status=Open">
        <span>Open orders</span>
        <strong>{open}</strong>
      </a>
      <a href="#/admin/inventory">
        <span>Available units</span>
        <strong>{units}</strong>
      </a>
      <a href="#/admin/inventory?stock=low">
        <span>Low stock</span>
        <strong>
          {low} <small>of {catalog.length} items</small>
        </strong>
      </a>
    </section>
  )
}

function Overview() {
  const queue = derived(() => shop.orders.filter((order) => order.status === 'Open'))
  const restock = derived(() =>
    shop.products.filter((p) => p.stock <= lowStock).sort((a, b) => a.stock - b.stock),
  )
  return (
    <div class="pt-columns">
      <section class="pt-panel">
        <div class="pt-row pt-heading">
          <h2>Fulfillment queue</h2>
          <a href="#/admin/orders">
            Orders <Icon name="right" size={15} />
          </a>
        </div>
        <For each={queue} by={(o) => o.id}>
          {(o) => (
            <div class="pt-row pt-queue">
              <div>
                <strong>#{o().id}</strong>
                <small>
                  {o().qty} × {detail(o().sku).name}
                </small>
              </div>
              <strong>{money(o().qty * o().cents)}</strong>
              <button
                class="pt-button"
                aria-label={'Fulfill order #' + o().id}
                onClick={() => finish(o().id, 'Fulfilled')}
              >
                Fulfill
              </button>
            </div>
          )}
        </For>
        {!queue.length && (
          <p class="pt-empty">
            All caught up. <a href="#/admin/orders">Create an order</a>
          </p>
        )}
      </section>
      <section class="pt-panel">
        <div class="pt-row pt-heading">
          <h2>Restock list</h2>
          <a href="#/admin/inventory?stock=low">
            Inventory <Icon name="right" size={15} />
          </a>
        </div>
        <For each={restock} by={(p) => p.sku}>
          {(p) => (
            <a class="pt-row pt-restock" href={'#/admin/inventory?edit=' + p().sku}>
              <Item sku={p().sku} />
              <span class="pt-badge" data-state={p().stock ? 'low' : 'out'}>
                {p().stock ? p().stock + ' left' : 'Sold out'}
              </span>
            </a>
          )}
        </For>
        {!restock.length && <p class="pt-empty">All items are above the low stock threshold.</p>}
        <p class="pt-note">Items with {lowStock} or fewer available units appear here.</p>
      </section>
    </div>
  )
}

function Editor(props: { sku: string; close: () => void }) {
  const item = product(props.sku)
  let price = (item.cents / 100).toFixed(2)
  let stock = String(item.stock)
  let error = ''
  return (
    <form
      class="pt-editor"
      aria-label="Edit product"
      onSubmit={(e) => {
        e.preventDefault()
        error = edit(item.sku, stock, price)
        if (!error) props.close()
      }}
    >
      <strong>Edit {detail(item.sku).name}</strong>
      <label>
        Available units
        <input inputmode="numeric" bind:value={stock} />
      </label>
      <label>
        Unit price ($)
        <input inputmode="decimal" bind:value={price} />
      </label>
      <div class="pt-controls">
        <button class="pt-button pt-primary">Save changes</button>
        <button class="pt-button" type="button" onClick={props.close}>
          Cancel
        </button>
      </div>
      {error && (
        <p class="pt-error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

function Inventory(props: { query: URLSearchParams }) {
  const initial = props.query.get('edit') || ''
  let editing = detail(initial) ? initial : ''
  let query = ''
  let status = props.query.get('stock') === 'low' ? 'low' : 'all'
  const shown = derived(() =>
    shop.products.filter((p) => {
      const matches = (p.sku + ' ' + detail(p.sku).name)
        .toLowerCase()
        .includes(query.trim().toLowerCase())
      return (
        matches && (status === 'all' || (status === 'low' ? p.stock <= lowStock : p.stock === 0))
      )
    }),
  )
  return (
    <section class="pt-panel">
      <div class="pt-row pt-heading">
        <h2>
          Inventory{' '}
          <small>
            {shown.length} of {catalog.length}
          </small>
        </h2>
        <div class="pt-controls">
          <input
            type="search"
            aria-label="Search inventory"
            placeholder="Search name or SKU"
            bind:value={query}
          />
          <select aria-label="Stock filter" bind:value={status}>
            <option value="all">All stock</option>
            <option value="low">Low stock</option>
            <option value="out">Sold out</option>
          </select>
        </div>
      </div>
      {editing && (
        <Editor
          sku={editing}
          close={() => {
            editing = ''
          }}
        />
      )}
      <For each={shown} by={(p) => p.sku}>
        {(p) => (
          <div class="pt-row pt-product">
            <Item sku={p().sku} />
            <strong>{money(p().cents)}</strong>
            <span
              class="pt-badge"
              data-state={!p().stock ? 'out' : p().stock <= lowStock ? 'low' : 'ok'}
            >
              {p().stock} available
            </span>
            <button
              class="pt-button"
              aria-label={'Edit ' + detail(p().sku).name}
              onClick={() => {
                editing = p().sku
              }}
            >
              Edit
            </button>
          </div>
        )}
      </For>
      {!shown.length && (
        <p class="pt-empty">
          No products match these filters.{' '}
          <button
            onClick={() => {
              query = ''
              status = 'all'
            }}
          >
            Clear filters
          </button>
        </p>
      )}
    </section>
  )
}

function Orders(props: { query: URLSearchParams }) {
  const filter = props.query.get('status') || ''
  let status = ['Open', 'Fulfilled', 'Cancelled'].includes(filter) ? filter : 'All'
  let sku = shop.products.find((p) => p.stock)?.sku || catalog[0].sku
  let quantity = '1'
  let error = ''
  const current = derived(() => product(sku))
  const shown = derived(() => shop.orders.filter((o) => status === 'All' || o.status === status))
  const amount = derived(() =>
    /^\d+$/.test(quantity) && Number(quantity) > 0 && Number(quantity) <= current.stock
      ? money(current.cents * Number(quantity))
      : '—',
  )
  return (
    <div class="pt-columns pt-orders">
      <form
        class="pt-panel pt-create"
        aria-label="Create order"
        onSubmit={(e) => {
          e.preventDefault()
          error = place(sku, quantity)
          if (!error) {
            quantity = '1'
            status = 'All'
          }
        }}
      >
        <h2>New order</h2>
        <label>
          Product
          <select
            bind:value={sku}
            onChange={() => {
              error = ''
            }}
          >
            {catalog.map((item) => (
              <option value={item.sku}>{item.name}</option>
            ))}
          </select>
        </label>
        <label>
          Quantity
          <input inputmode="numeric" bind:value={quantity} />
        </label>
        <small>
          {current.stock} available · {money(current.cents)} each
        </small>
        <div class="pt-total">
          <span>Order total</span>
          <strong>{amount}</strong>
        </div>
        {error && (
          <p class="pt-error" role="alert">
            {error}
          </p>
        )}
        <button class="pt-button pt-primary" disabled={!current.stock}>
          {current.stock ? 'Place order' : 'Sold out'}
        </button>
        <p>Placing an order reserves stock. Cancel an open order to return the units.</p>
      </form>
      <section class="pt-panel">
        <div class="pt-row pt-heading">
          <h2>
            Orders <small>{shown.length}</small>
          </h2>
          <select aria-label="Order status" bind:value={status}>
            <option value="All">All statuses</option>
            <option>Open</option>
            <option>Fulfilled</option>
            <option>Cancelled</option>
          </select>
        </div>
        <For each={shown} by={(o) => o.id}>
          {(o) => (
            <div class="pt-row pt-order" data-order={o().id}>
              <div>
                <strong>#{o().id}</strong>
                <small>
                  {o().qty} × {detail(o().sku).name}
                </small>
              </div>
              <strong>{money(o().qty * o().cents)}</strong>
              <span class="pt-badge" data-state={o().status}>
                {o().status}
              </span>
              <div class="pt-controls">
                {o().status === 'Open' && (
                  <>
                    <button
                      class="pt-button"
                      aria-label={'Fulfill order #' + o().id}
                      onClick={() => finish(o().id, 'Fulfilled')}
                    >
                      Fulfill
                    </button>
                    <button
                      class="pt-text"
                      aria-label={'Cancel order #' + o().id}
                      onClick={() => finish(o().id, 'Cancelled')}
                    >
                      Cancel
                    </button>
                  </>
                )}
              </div>
            </div>
          )}
        </For>
        {!shown.length && (
          <p class="pt-empty">
            No orders with this status.{' '}
            <button
              onClick={() => {
                status = 'All'
              }}
            >
              Show all orders
            </button>
          </p>
        )}
      </section>
    </div>
  )
}

export default function Admin(props: { params: Record<string, string>; query: URLSearchParams }) {
  const section = props.params.section ?? 'overview'
  let confirmReset = false
  return (
    <main class="container paper-trail">
      <div class="pt-title">
        <div>
          <h1>
            Store admin<span class="period">.</span>
          </h1>
          <p>Paper Trail · Stationery shop</p>
        </div>
        <div class="pt-reset">
          {confirmReset ? (
            <>
              <span>Replace all demo changes?</span>
              <button
                class="pt-button"
                onClick={() => {
                  confirmReset = false
                }}
              >
                Keep changes
              </button>
              <button
                class="pt-button pt-primary"
                onClick={() => {
                  reset()
                  confirmReset = false
                  window.location.hash = '/admin'
                }}
              >
                Restore demo
              </button>
            </>
          ) : (
            <>
              <span>
                {shop.notice && !shop.saved ? 'In memory only' : 'Demo data · This tab only'}
              </span>
              <button
                class="pt-button"
                onClick={() => {
                  confirmReset = true
                }}
              >
                <Icon name="reset" size={15} /> Reset demo
              </button>
            </>
          )}
        </div>
      </div>
      <nav aria-label="Store sections">
        <a href="#/admin" aria-current={section === 'overview' ? 'page' : null}>
          Overview
        </a>
        <a href="#/admin/inventory" aria-current={section === 'inventory' ? 'page' : null}>
          Inventory
        </a>
        <a href="#/admin/orders" aria-current={section === 'orders' ? 'page' : null}>
          Orders
        </a>
      </nav>
      <Metrics />
      <p role="status" class="pt-message">
        {shop.notice}
      </p>
      {section === 'overview' ? (
        <Overview />
      ) : section === 'inventory' ? (
        <Inventory query={props.query} />
      ) : section === 'orders' ? (
        <Orders query={props.query} />
      ) : (
        <p class="pt-empty">
          Unknown section. <a href="#/admin">Back to overview</a>
        </p>
      )}
    </main>
  )
}
