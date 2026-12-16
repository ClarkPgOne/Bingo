import { lazy, mount } from 'bingox'
import { createRouter, type LayoutProps, type RouteProps } from '@bingox/router'
import Inventory from './Inventory.js'
import { audit, pulse, stock, track, Zone } from './warehouse.js'

function Warehouse({ children }: LayoutProps) {
  track('layouts')
  let zone = 'North'
  Zone.provide(zone, (next) => {
    zone = next
  })
  return (
    <section>
      <h1>{zone}</h1>
      {children}
    </section>
  )
}

function App() {
  const router = createRouter(
    {
      '/': () => (
        <output>
          {stock.state.name} / {stock.state.edits}
        </output>
      ),
      '/warehouse': {
        layout: Warehouse,
        children: {
          '': Inventory,
          ':id': lazy<RouteProps>(() => import('./Editor.js')),
        },
      },
    },
    {
      mode: 'history',
      async beforeEach(to) {
        return to.path !== '/warehouse/denied'
      },
    },
  )
  return (
    <main>
      <nav>
        <button id="home" onClick={() => router.navigate('/', true)}>
          Home
        </button>
        <button id="stock" onClick={() => router.navigate('/warehouse', true)}>
          Inventory
        </button>
        <button id="denied" onClick={() => router.navigate('/warehouse/denied', true)}>
          Restricted
        </button>
        <button id="edit" onClick={() => router.navigate('/warehouse/17', true)}>
          Edit item
        </button>
      </nav>
      <router.View />
    </main>
  )
}

const dispose = mount(App, '#app')
Object.assign(window, { audit, dispose, ping: () => pulse.value++ })
