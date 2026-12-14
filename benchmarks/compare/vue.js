import { createApp, shallowRef, nextTick } from 'vue'
import { render } from 'virtual:vue-render'
import { records, changed, swapped } from './model.js'

export function create(host, n, keys) {
  const rows = shallowRef(records(n, keys))
  const app = createApp({ setup: () => ({ rows }), render })
  app.mount(host)
  return {
    update() {
      rows.value = changed(rows.value)
      return nextTick()
    },
    swap() {
      rows.value = swapped(rows.value)
      return nextTick()
    },
    dispose() {
      app.unmount()
    },
  }
}
