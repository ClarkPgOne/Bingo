import { createStore } from '@bingox/store'
import { createContext } from 'bingox/components'

export const session = createStore({
  dirty: false,
  blocked: 0,
  cancellations: 0,
  balance: -1,
})
export const UnitPrice = createContext(0)
export type Sale = {
  id: number
  units: number
  amount: number
  customer: string
  delivery: string
  labels: string
}
export async function inventory() {
  const reply = await fetch('/api/stock', { cache: 'no-store' })
  const data = await reply.json()
  session.patch({ balance: data.available })
}
