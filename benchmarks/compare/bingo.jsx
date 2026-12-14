import { mount, signal, For, flushSync } from '@bingo/core'
import { label, swapped } from './model.js'

export function create(host, n, keys) {
  const rows = signal(
    Array.from({ length: n }, (_, id) => ({ id: keys[id], name: signal(label(id)) })),
  )
  const dispose = mount(
    () => (
      <ul>
        <For each={rows.value} by={(row) => row.id}>
          {(row) => <li>{row().name.value}</li>}
        </For>
      </ul>
    ),
    host,
  )
  return {
    update() {
      const values = rows.value
      for (let i = 0; i < n; i += 10) values[i].name.value += '!'
      flushSync()
    },
    swap() {
      rows.value = swapped(rows.value)
      flushSync()
    },
    dispose,
  }
}
