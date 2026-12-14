import { mount, signal, flushSync } from '@bingo/core'
import { mutable, reactive } from '@bingo/store'
import {
  FIELD_COUNT,
  tree,
  leafAt,
  records,
  changeRecords,
  readRecord,
  writeRecord,
  replaceRecord,
  validate,
} from './model.js'

function Tree(props) {
  const node = props.node
  if (!node.children) return <span>{node.value}</span>
  return (
    <div>
      {node.children.map((child) => (
        <Tree node={child} />
      ))}
    </div>
  )
}

function treeDriver(host) {
  const { root, leaves } = tree(signal)
  const dispose = mount(() => <Tree node={root} />, host)
  return {
    update(step) {
      leaves[leafAt(step)].value = String(step)
      flushSync()
    },
    dispose,
  }
}

function deepDriver(host) {
  // The frozen runtime only has shallow signals. Preserve its public update semantics.
  if (__BINGO_BEFORE__ || __BINGO_RECORD__) {
    const data = records(__BINGO_BEFORE__ ? signal : mutable)
    const dispose = mount(
      () => (
        <div>
          {data.map((row) => (
            <span>{readRecord(row.value)}</span>
          ))}
        </div>
      ),
      host,
    )
    return {
      update(step) {
        changeRecords(step, (i, value) => {
          if (__BINGO_BEFORE__) data[i].value = replaceRecord(data[i].value, value)
          else data[i].mutate((row) => writeRecord(row, value))
        })
        flushSync()
      },
      dispose,
    }
  }
  const data = records(reactive)
  const dispose = mount(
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
      changeRecords(step, (i, value) => writeRecord(data[i], value))
      flushSync()
    },
    dispose,
  }
}

function Field() {
  let text = ''
  return (
    <label>
      <input type="text" bind:value={text} />
      <span>{validate(text)}</span>
    </label>
  )
}

function formDriver(host) {
  const dispose = mount(
    () => (
      <form>
        {Array.from({ length: FIELD_COUNT }, () => (
          <Field />
        ))}
      </form>
    ),
    host,
  )
  return { settle: flushSync, dispose }
}

export function create(host, scenario) {
  if (scenario === 'tree') return treeDriver(host)
  if (scenario === 'deep') return deepDriver(host)
  if (scenario === 'form') return formDriver(host)
  throw Error('Unknown scenario: ' + scenario)
}
