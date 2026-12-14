import { createApp, h, nextTick, reactive, ref } from 'vue'
import {
  FIELD_COUNT,
  tree,
  leafAt,
  records,
  changeRecords,
  readRecord,
  writeRecord,
  validate,
} from './model.js'

// Render functions keep the recursive tree and per-field components explicit.
const Tree = {
  props: ['node'],
  setup(props) {
    const node = props.node
    if (!node.children) return () => h('span', node.value)
    return () =>
      h(
        'div',
        node.children.map((child, i) => h(Tree, { key: i, node: child })),
      )
  },
}
const RecordValue = {
  props: ['row'],
  setup(props) {
    return () => h('span', readRecord(props.row))
  },
}
const Field = {
  setup() {
    const text = ref('')
    const onInput = (e) => {
      text.value = e.currentTarget.value
    }
    return () =>
      h('label', [
        h('input', { type: 'text', value: text.value, onInput }),
        h('span', validate(text.value)),
      ])
  },
}
export function create(host, scenario) {
  if (scenario === 'tree') {
    const { root, leaves } = tree(ref)
    const app = createApp(Tree, { node: root })
    app.mount(host)
    return {
      update(step) {
        leaves[leafAt(step)].value = String(step)
        return nextTick()
      },
      dispose() {
        app.unmount()
      },
    }
  }
  if (scenario === 'deep') {
    const data = records(reactive)
    const app = createApp({
      render: () =>
        h(
          'div',
          data.map((row, i) => h(RecordValue, { key: i, row })),
        ),
    })
    app.mount(host)
    return {
      update(step) {
        changeRecords(step, (i, value) => writeRecord(data[i], value))
        return nextTick()
      },
      dispose() {
        app.unmount()
      },
    }
  }
  if (scenario === 'form') {
    const app = createApp({
      render: () =>
        h(
          'form',
          Array.from({ length: FIELD_COUNT }, (_, i) => h(Field, { key: i })),
        ),
    })
    app.mount(host)
    return {
      settle: () => nextTick(),
      dispose() {
        app.unmount()
      },
    }
  }
  throw Error('Unknown scenario: ' + scenario)
}
