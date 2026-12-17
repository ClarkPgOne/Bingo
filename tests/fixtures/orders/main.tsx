import { mount, lazy, For, onCleanup } from 'bingox'
import { createRouter, type RouteProps, type LayoutProps } from '@bingox/router'
import { session, UnitPrice, type Sale, inventory } from './state'

function Desk({ children }: LayoutProps) {
  let price = 1250
  UnitPrice.provide(price, (value) => {
    price = value
  })
  return (
    <section>
      <p>
        Available <strong id="stock">{session.state.balance}</strong>
      </p>
      {children}
    </section>
  )
}
function Ledger() {
  let rows: Sale[] = []
  const ctl = new AbortController()
  onCleanup(() => ctl.abort())
  fetch('/api/orders', { signal: ctl.signal, cache: 'no-store' })
    .then((r) => r.json())
    .then((data) => {
      rows = data
    })
    .catch((e) => {
      if (!ctl.signal.aborted) throw e
    })
  return (
    <div>
      <h2>Sales journal</h2>
      <ul>
        <For each={rows} by={(r) => r.id}>
          {(row) => (
            <li>
              {row().customer} / {row().units} / {row().amount} / {row().labels}
            </li>
          )}
        </For>
      </ul>
      <button
        id="reverse"
        onClick={() => {
          rows = rows.slice().reverse()
        }}
      >
        Reverse
      </button>
    </div>
  )
}
function App() {
  const router = createRouter(
    {
      '/': () => <h2>Dashboard</h2>,
      '/shop': {
        layout: Desk,
        children: {
          new: lazy<RouteProps>(() => import('./checkout')),
          orders: Ledger,
        },
      },
      '/reports': () => <h2>Reports</h2>,
    },
    {
      mode: 'history',
      async beforeEach(to, from, signal) {
        if (session.state.dirty && from?.path === '/shop/new' && to.path !== from.path) {
          session.patch({ blocked: session.state.blocked + 1 })
          return false
        }
        if (to.path === '/reports') {
          const r = await fetch('/api/slow', { signal }).catch(() => null)
          if (signal.aborted) session.patch({ cancellations: session.state.cancellations + 1 })
          return r?.ok ?? false
        }
        return true
      },
    },
  )
  void inventory()
  return (
    <main>
      <nav>
        <button id="home" onClick={() => router.navigate('/')}>
          Home
        </button>
        <button id="new" onClick={() => router.navigate('/shop/new')}>
          New
        </button>
        <button id="journal" onClick={() => router.navigate('/shop/orders')}>
          Orders
        </button>
        <button id="report" onClick={() => router.navigate('/reports')}>
          Reports
        </button>
      </nav>
      <span id="blocked">{session.state.blocked}</span>
      <span id="cancelled">{session.state.cancellations}</span>
      <span id="busy">{router.pending ? 'Pending' : 'Idle'}</span>
      <router.View />
    </main>
  )
}

mount(App, '#app')
