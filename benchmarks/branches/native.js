import { tree } from './model.js'

function render(node) {
  if (!node.children) {
    const leaf = document.createElement('span')
    leaf.textContent = node.value
    return leaf
  }
  const group = document.createElement('div')
  if (node.editable) node.element = group
  for (const child of node.children) group.appendChild(render(child))
  return group
}

export function create(host) {
  const { root, branches } = tree((children) => ({ children, editable: true }))
  host.replaceChildren(render(root))
  return {
    update(index, children) {
      const branch = branches[index]
      branch.children = children
      branch.element.replaceChildren(...children.map(render))
    },
    dispose() {
      host.replaceChildren()
    },
  }
}
