import { label } from './model.js'

export function create(host, n) {
  const list = document.createElement('ul')
  const nodes = Array.from({ length: n }, (_, i) => {
    const li = document.createElement('li')
    const text = document.createTextNode(label(i))
    li.appendChild(text)
    list.appendChild(li)
    return text
  })
  host.replaceChildren(list)
  return {
    update() {
      for (let i = 0; i < n; i += 10) nodes[i].data += '!'
    },
    swap() {
      const first = list.firstElementChild
      list.insertBefore(list.lastElementChild, first)
      list.appendChild(first)
      const previous = nodes[0]
      nodes[0] = nodes[n - 1]
      nodes[n - 1] = previous
    },
    dispose() {
      host.replaceChildren()
    },
  }
}
