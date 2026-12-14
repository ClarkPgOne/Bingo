import { memo } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { records, changed, swapped } from './model.js'

const Row = memo(function Row({ row }) {
  return <li>{row.name}</li>
})

export function create(host, n, keys) {
  const root = createRoot(host)
  // Keep state outside the view only to drive identical operations from the harness.
  let rows = records(n, keys)
  function View({ items }) {
    return (
      <ul>
        {items.map((row) => (
          <Row key={row.id} row={row} />
        ))}
      </ul>
    )
  }
  function commit() {
    flushSync(() => root.render(<View items={rows} />))
  }
  commit()
  return {
    update() {
      rows = changed(rows)
      commit()
    },
    swap() {
      rows = swapped(rows)
      commit()
    },
    dispose() {
      root.unmount()
    },
  }
}
