import { createApp, h, nextTick, shallowRef } from 'vue'
import { tree } from './model.js'

function editable(children) {
  const list = shallowRef(children)
  return {
    get children() {
      return list.value
    },
    set children(next) {
      list.value = next
    },
  }
}

const Tree = {
  props: ['node'],
  setup(props) {
    return () => {
      // A reused component receives a new node when its group changes.
      const node = props.node
      if (!node.children) return h('span', node.value)
      return h(
        'div',
        node.children.map((child, key) => h(Tree, { key, node: child })),
      )
    }
  },
}

export function create(host) {
  const { root, branches } = tree(editable)
  const app = createApp(Tree, { node: root })
  app.mount(host)
  return {
    update(index, children) {
      branches[index].children = children
      return nextTick()
    },
    dispose() {
      app.unmount()
    },
  }
}
