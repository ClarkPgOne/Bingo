import { useLayoutEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { tree } from './model.js'

// Keep state on each editable branch so a local edit does not rerender the root.
function Editable({ node }) {
  const [children, setChildren] = useState(node.children)
  useLayoutEffect(() => {
    node.update = setChildren
    return () => {
      delete node.update
    }
  }, [node])
  return (
    <div>
      {children.map((child, index) => (
        <Tree key={index} node={child} />
      ))}
    </div>
  )
}

function Tree({ node }) {
  if (!node.children) return <span>{node.value}</span>
  return (
    <div>
      {node.children.map((child, index) => {
        const Branch = child.editable ? Editable : Tree
        return <Branch key={index} node={child} />
      })}
    </div>
  )
}

export function create(host) {
  const { root, branches } = tree((children) => ({ children, editable: true }))
  const view = createRoot(host)
  flushSync(() => view.render(<Tree node={root} />))
  return {
    update(index, children) {
      flushSync(() => branches[index].update(children))
    },
    dispose() {
      view.unmount()
    },
  }
}
