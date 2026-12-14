import { afterEach, expect, it, vi } from 'vitest'

const key = 'bingo-paper-trail-v1'
// The demo restores once at module load. Reimport it without clearing this tab's data.
async function reload() {
  vi.resetModules()
  return import('../examples/playground/src/admin/store')
}

afterEach(() => {
  vi.restoreAllMocks()
  sessionStorage.removeItem(key)
})

it('reserves the last units, captures the sale price and returns cancelled stock only once', async () => {
  const { edit, place, finish, product, shop, money } = await reload()
  const sku = 'NT-03'
  expect(edit(sku, '3', '0.29')).toBe('')
  const lastId = shop.orders[0].id
  expect(place(sku, '3')).toBe('')
  const order = shop.orders[0]
  expect(order).toEqual({ id: lastId + 1, sku, qty: 3, cents: 29, status: 'Open' })
  expect(product(sku).stock).toBe(0)
  expect(place(sku, '1')).toMatch(/out of stock/i)
  expect(edit(sku, '0', '12.95')).toBe('')
  expect(money(shop.orders[0].cents * order.qty)).toBe('$0.87')
  finish(order.id, 'Cancelled')
  finish(order.id, 'Cancelled')
  finish(order.id, 'Fulfilled')
  expect(shop.orders[0].status).toBe('Cancelled')
  expect(product(sku)).toMatchObject({ stock: 3, cents: 1295 })
  expect(place(sku, '2')).toBe('')
  expect(shop.orders[0]).toMatchObject({ id: order.id + 1, cents: 1295, qty: 2 })
})

it('limits edits by all outstanding reservations, then frees capacity after fulfillment', async () => {
  const { edit, place, finish, product, shop, stockLimit } = await reload()
  const sku = 'PN-02'
  const existing = shop.orders.find((o) => o.sku === sku && o.status === 'Open')!
  expect(place(sku, '1')).toBe('')
  const current = shop.orders[0]
  const available = stockLimit - existing.qty - current.qty
  expect(edit(sku, String(available + 1), '1.00')).toContain(String(available))
  expect(edit(sku, String(available), '9999.99')).toBe('')
  finish(current.id, 'Fulfilled')
  finish(current.id, 'Cancelled')
  expect(product(sku).stock).toBe(available)
  expect(shop.orders[0].status).toBe('Fulfilled')
  expect(edit(sku, String(available + 1), '0.01')).toBe('')
  finish(existing.id, 'Cancelled')
  expect(product(sku)).toMatchObject({ stock: stockLimit, cents: 1 })
})

it('leaves the last saved shop untouched when order and inventory validation fails', async () => {
  const { reset, product, shop, edit, place, finish } = await reload()
  reset()
  const saved = sessionStorage.getItem(key)
  const { products, orders, notice } = shop
  const sku = 'NB-01'
  for (const n of ['', '0', '-1', '2.5', '1e1', String(product(sku).stock + 1)])
    expect(place(sku, n)).toMatch(/quantity/)
  for (const n of ['', '-1', '0.5', '1e2', '10000'])
    expect(edit(sku, n, '1.50')).toMatch(/quantity/)
  for (const p of ['', '0', '1.005', '1e2', '-5', '.99', '10000.00'])
    expect(edit(sku, '2', p)).toMatch(/price/)
  expect(place('unknown', '1')).toMatch(/\S/)
  expect(edit('unknown', '1', '2.00')).toMatch(/\S/)
  finish(-1, 'Fulfilled')
  expect(shop.products).toBe(products)
  expect(shop.orders).toBe(orders)
  expect(shop.notice).toBe(notice)
  expect(sessionStorage.getItem(key)).toBe(saved)
})

it('restores orders, stock and numbering across tab reloads and persists a demo reset', async () => {
  const first = await reload()
  const sku = 'NB-04'
  const seed = { products: first.shop.products, orders: first.shop.orders }
  expect(first.edit(sku, '5', '8.95')).toBe('')
  expect(first.place(sku, '2')).toBe('')
  expect(first.shop.saved).toBe(true)
  const order = first.shop.orders[0]
  const second = await reload()
  expect(second.shop).not.toBe(first.shop)
  expect(second.shop.orders[0]).toEqual(order)
  expect(second.product(sku)).toMatchObject({ stock: 3, cents: 895 })
  second.finish(order.id, 'Cancelled')
  const third = await reload()
  expect(third.product(sku).stock).toBe(5)
  expect(third.place(sku, '5')).toBe('')
  expect(third.shop.orders[0].id).toBe(order.id + 1)
  third.reset()
  expect((await reload()).shop).toMatchObject(seed)
})

it('discards malformed sessions and a damaged order or catalog instead of restoring partial state', async () => {
  const original = await reload()
  const seed = { products: original.shop.products, orders: original.shop.orders }
  expect(original.place('NB-01', '2')).toBe('')
  const saved = sessionStorage.getItem(key)!
  const damaged = (mutate: (state: typeof seed) => void) => {
    const state = JSON.parse(saved)
    mutate(state)
    return JSON.stringify(state)
  }
  for (const data of [
    '{',
    'null',
    '{}',
    damaged((s) => {
      s.orders[0].sku = 'unknown'
    }),
    damaged((s) => {
      s.orders[0].id = s.orders[1].id
    }),
    damaged((s) => {
      s.orders[0].qty = 0
    }),
    damaged((s) => {
      s.orders[0].cents = 1.5
    }),
    damaged((s) => {
      s.products[0].stock = original.stockLimit
    }),
    damaged((s) => {
      s.products.pop()
    }),
  ]) {
    sessionStorage.setItem(key, data)
    expect((await reload()).shop).toMatchObject(seed)
  }
})

it('keeps the shop usable in memory if storage is unavailable, then saves on a later edit', async () => {
  const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('Storage blocked', 'SecurityError')
  })
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage full', 'QuotaExceededError')
  })
  const { place, shop, product, finish } = await reload()
  const sku = 'NB-01'
  const available = product(sku).stock
  expect(place(sku, '2')).toBe('')
  expect(shop.saved).toBe(false)
  expect(product(sku).stock).toBe(available - 2)
  const { id } = shop.orders[0]
  read.mockRestore()
  write.mockRestore()
  finish(id, 'Fulfilled')
  expect(shop.saved).toBe(true)
  const restored = await reload()
  expect(restored.shop.orders[0]).toMatchObject({ id, status: 'Fulfilled' })
  expect(restored.product(sku).stock).toBe(available - 2)
})

it('publishes matching inventory and order totals together for each committed change', async () => {
  const { shop, product, place, finish } = await reload()
  const { effect, nextTick } = await import('@bingo/core')
  const sku = 'NT-03'
  const counts: number[][] = []
  const stop = effect(() => {
    counts.push([
      product(sku).stock,
      shop.orders.reduce((sum, o) => sum + (o.sku === sku && o.status === 'Open' ? o.qty : 0), 0),
    ])
  })
  try {
    const stock = product(sku).stock
    expect(place(sku, '4')).toBe('')
    await nextTick()
    finish(shop.orders[0].id, 'Cancelled')
    await nextTick()
    expect(counts).toEqual([
      [stock, 0],
      [stock - 4, 4],
      [stock, 0],
    ])
  } finally {
    stop()
  }
})
