import { createContext } from 'bingox/components'

export const Amount = createContext(2)
export const Profile = createContext({ name: 'Guest', scores: [] as number[] })
export const Client = {
  version: 'v1',
  use() {
    return this.version
  },
  provide(value: { id: number }) {
    return value
  },
}
