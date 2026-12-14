import { createSignal } from 'solid-js'
import { render } from 'solid-js/web'
import { tree } from './model.js'

function editable(children) {
  const [read, write] = createSignal(children)
  return {
    get children() {
      return read()
    },
    set children(next) {
      write(next)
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
  const dispose = render(() => <Tree node={root} />, host)
  return {
    update(index, children) {
      branches[index].children = children
    },
    dispose,
  }
}
