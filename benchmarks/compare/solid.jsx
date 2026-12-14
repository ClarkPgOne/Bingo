import { batch, createSignal, For } from 'solid-js'
import { render } from 'solid-js/web'
import { label, swapped } from './model.js'

export function create(host, n, keys) {
  const [rows, setRows] = createSignal(
    Array.from({ length: n }, (_, id) => {
      const [name, setName] = createSignal(label(id))
      return { id: keys[id], name, setName }
    }),
  )
  const dispose = render(
    () => (
      <ul>
        <For each={rows()}>{(row) => <li>{row.name()}</li>}</For>
      </ul>
    ),
    host,
  )
  return {
    update() {
      const values = rows()
      batch(() => {
        for (let i = 0; i < n; i += 10) values[i].setName(values[i].name() + '!')
      })
    },
    swap() {
      setRows(swapped(rows()))
    },
    dispose,
  }
}
