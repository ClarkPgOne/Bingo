import { flushSync, mount, signal } from '@bingo/core'
import { tree } from './model.js'

function editable(children) {
  const list = signal(children)
  return {
    get children() {
      return list.value
    },
    set children(next) {
      list.value = next
    },
  }
}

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

export function create(host) {
  const { root, branches } = tree(editable)
  const dispose = mount(() => <Tree node={root} />, host)
  return {
    update(index, children) {
      branches[index].children = children
      flushSync()
    },
    dispose,
  }
}
