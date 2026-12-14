import { memo, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import {
  FIELD_COUNT,
  tree,
  leafAt,
  replaceLeaf,
  records,
  changeRecords,
  readRecord,
  replaceRecord,
  validate,
} from './model.js'

const Tree = memo(function Branch({ node }) {
  if (!node.children) return <span>{node.value}</span>
  return (
    <div>
      {node.children.map((child, i) => (
        <Tree key={i} node={child} />
      ))}
    </div>
  )
})
const RecordValue = memo(function RecordValue({ row }) {
  return <span>{readRecord(row)}</span>
})
function Deep({ data }) {
  return (
    <div>
      {data.map((row, i) => (
        <RecordValue key={i} row={row} />
      ))}
    </div>
  )
}
function Field() {
  const [text, setText] = useState('')
  return (
    <label>
      <input type="text" value={text} onInput={(e) => setText(e.currentTarget.value)} />
      <span>{validate(text)}</span>
    </label>
  )
}
function Form() {
  return (
    <form>
      {Array.from({ length: FIELD_COUNT }, (_, i) => (
        <Field key={i} />
      ))}
    </form>
  )
}

export function create(host, scenario) {
  const view = createRoot(host)
  const dispose = () => view.unmount()
  const render = (node) => flushSync(() => view.render(node))
  if (scenario === 'tree') {
    let { root } = tree((value) => ({ value }))
    render(<Tree node={root} />)
    return {
      update(step) {
        root = replaceLeaf(root, leafAt(step), String(step))
        render(<Tree node={root} />)
      },
      dispose,
    }
  }
  if (scenario === 'deep') {
    let data = records()
    render(<Deep data={data} />)
    return {
      update(step) {
        const next = data.slice()
        changeRecords(step, (i, value) => {
          next[i] = replaceRecord(data[i], value)
        })
        data = next
        render(<Deep data={data} />)
      },
      dispose,
    }
  }
  if (scenario === 'form') {
    render(<Form />)
    return {
      settle() {
        flushSync(() => {})
      },
      dispose,
    }
  }
  throw Error('Unknown scenario: ' + scenario)
}
