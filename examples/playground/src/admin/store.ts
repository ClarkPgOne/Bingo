import { createStore } from '@bingox/store'

export const catalog = [
  { sku: 'NB-01', name: 'Grid notebook', color: '#7761db', icon: 'book' },
  { sku: 'PN-02', name: 'Ink pen set', color: '#167f82', icon: 'pen' },
  { sku: 'NT-03', name: 'Sticky notes', color: '#bc7020', icon: 'note' },
  { sku: 'NB-04', name: 'Pocket journal', color: '#b44c75', icon: 'book' },
  { sku: 'PN-05', name: 'Graphite pencils', color: '#4768bb', icon: 'pen' },
  { sku: 'NT-06', name: 'Memo pad', color: '#527e37', icon: 'note' },
] as const

type Product = { sku: string; stock: number; cents: number }
type Status = 'Open' | 'Fulfilled' | 'Cancelled'
export type Order = { id: number; sku: string; qty: number; cents: number; status: Status }
type Shop = { products: Product[]; orders: Order[] }

export const lowStock = 5
export const stockLimit = 9999
const priceLimit = 999999
const key = 'bingo-paper-trail-v1'
const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
export const money = (cents: number) => usd.format(cents / 100)
export const detail = (sku: string) => catalog.find((entry) => entry.sku === sku)!

// Inventory counts are available units. Each open order already reserves its quantity.
function seed(): Shop {
  const stock = [21, 4, 13, 0, 30, 5]
  const cents = [1450, 1800, 550, 1200, 850, 750]
  return {
    products: catalog.map(({ sku }, i) => ({ sku, stock: stock[i], cents: cents[i] })),
    orders: [
      { id: 1045, sku: 'PN-02', qty: 2, cents: 1800, status: 'Open' },
      { id: 1044, sku: 'NB-01', qty: 3, cents: 1450, status: 'Open' },
      { id: 1043, sku: 'NT-03', qty: 5, cents: 550, status: 'Fulfilled' },
      { id: 1042, sku: 'NB-04', qty: 1, cents: 1200, status: 'Open' },
      { id: 1041, sku: 'PN-05', qty: 4, cents: 850, status: 'Fulfilled' },
    ],
  }
}

const valid = (n: number, max: number) => Number.isInteger(n) && n > 0 && n <= max
function reserved(shop: Shop, sku: string) {
  return shop.orders.reduce(
    (total, order) => (order.sku === sku && order.status === 'Open' ? total + order.qty : total),
    0,
  )
}

function restore(): Shop {
  try {
    const raw = sessionStorage.getItem(key)
    if (!raw) return seed()
    const shop: Shop = JSON.parse(raw)
    if (
      shop.products.length === catalog.length &&
      shop.orders.length &&
      shop.orders.every(
        (o, i) =>
          o.id === 1040 + shop.orders.length - i &&
          detail(o.sku) &&
          valid(o.qty, stockLimit) &&
          valid(o.cents, priceLimit) &&
          ['Open', 'Fulfilled', 'Cancelled'].includes(o.status),
      ) &&
      shop.products.every(
        (p, i) =>
          p.sku === catalog[i].sku &&
          valid(p.cents, priceLimit) &&
          Number.isInteger(p.stock) &&
          p.stock >= 0 &&
          p.stock + reserved(shop, p.sku) <= stockLimit,
      )
    )
      return shop
  } catch {
    // An unavailable storage area or invalid saved data should not block the example.
  }
  return seed()
}

const store = createStore({ ...restore(), saved: false, notice: '' })
export const shop = store.state
export const product = (sku: string) => shop.products.find((entry) => entry.sku === sku)!

function commit(next: Shop, notice: string) {
  let saved = false
  try {
    sessionStorage.setItem(key, JSON.stringify(next))
    saved = true
  } catch {
    // The store still works for the lifetime of this page.
  }
  store.patch({ ...next, saved, notice })
}

export function reset() {
  commit(seed(), 'Demo data restored.')
}

export function edit(sku: string, stock: string, price: string) {
  if (!detail(sku)) return 'Choose an existing product.'
  const limit = stockLimit - reserved(shop, sku)
  if (!/^\d+$/.test(stock) || Number(stock) > limit)
    return (
      'Enter a whole quantity from 0 to ' + limit + '. Open orders reserve the remaining capacity.'
    )
  const cents = Math.round(Number(price) * 100)
  if (!/^\d+(\.\d{1,2})?$/.test(price) || !valid(cents, priceLimit))
    return 'Enter a price from $0.01 to $9,999.99 with up to two decimal places.'
  const products = shop.products.map((p) =>
    p.sku === sku ? { ...p, stock: Number(stock), cents } : p,
  )
  commit({ products, orders: shop.orders }, detail(sku).name + ' updated.')
  return ''
}

function adjust(sku: string, by: number) {
  return shop.products.map((p) => (p.sku === sku ? { ...p, stock: p.stock + by } : p))
}

export function place(sku: string, quantity: string) {
  const p = product(sku)
  if (!p) return 'Choose an existing product.'
  if (!p.stock) return 'This product is out of stock.'
  const qty = Number(quantity)
  if (!/^\d+$/.test(quantity) || !valid(qty, p.stock))
    return 'Enter a whole quantity from 1 to ' + p.stock + '.'
  const id = shop.orders[0].id + 1
  const order: Order = { id, sku, qty, cents: p.cents, status: 'Open' }
  commit(
    { products: adjust(sku, -qty), orders: [order, ...shop.orders] },
    'Order #' + id + ' placed.',
  )
  return ''
}

export function finish(id: number, status: Exclude<Status, 'Open'>) {
  const order = shop.orders.find((o) => o.id === id)
  if (!order || order.status !== 'Open') return
  const products = status === 'Cancelled' ? adjust(order.sku, order.qty) : shop.products
  const orders = shop.orders.map((o) => (o.id === id ? { ...o, status } : o))
  commit(
    { products, orders },
    'Order #' +
      id +
      (status === 'Cancelled' ? ' cancelled. Units returned to stock.' : ' fulfilled.'),
  )
}
