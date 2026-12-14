import { batch, createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { createStore } from 'solid-js/store'
import {
  FIELD_COUNT,
  tree,
  leafAt,
  records,
  changeRecords,
  path,
  readRecord,
  validate,
} from './model.js'

function Tree(props) {
  const node = props.node
  if (!node.children) return <span>{node.value()}</span>
  return (
    <div>
      {node.children.map((child) => (
        <Tree node={child} />
      ))}
    </div>
  )
}

function Field() {
  const [text, setText] = createSignal('')
  return (
    <label>
      <input type="text" value={text()} onInput={(e) => setText(e.currentTarget.value)} />
      <span>{validate(text())}</span>
    </label>
  )
}

export function create(host, scenario) {
  if (scenario === 'tree') {
    const { root, leaves } = tree((initial) => {
      const [value, set] = createSignal(initial)
      return { value, set }
    })
    const dispose = render(() => <Tree node={root} />, host)
    return {
      update(step) {
        leaves[leafAt(step)].set(String(step))
      },
      dispose,
    }
  }
  if (scenario === 'deep') {
    const [data, set] = createStore(records())
    const dispose = render(
      () => (
        <div>
          {data.map((row) => (
            <span>{readRecord(row)}</span>
          ))}
        </div>
      ),
      host,
    )
    return {
      update(step) {
        batch(() => changeRecords(step, (i, value) => set(i, ...path, value)))
      },
      dispose,
    }
  }
  if (scenario === 'form') {
    const dispose = render(
      () => (
        <form>
          {Array.from({ length: FIELD_COUNT }, () => (
            <Field />
          ))}
        </form>
      ),
      host,
    )
    return { settle() {}, dispose }
  }
  throw Error('Unknown scenario: ' + scenario)
}
