import { create } from 'virtual:driver'
import { FIELD_COUNT, LEAF_COUNT, leafAt, changeRecords, validate } from './model.js'

const host = document.getElementById('app')
const setInput = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
let driver, fields
function assert(ok, message) {
  if (!ok) throw Error(message)
}
export const fieldAt = (step) => (Math.floor((step - 1) / 2) * 73 + 17) % FIELD_COUNT
export const inputAt = (step) => (step % 2 ? 'Bingo ' + step : '')

export function mount(scene) {
  driver = create(host, scene)
  // Locate event targets outside timing. Never keep the live collection after disposal.
  if (scene === 'form') fields = host.getElementsByTagName('input')
}
export function update(step) {
  if (!fields) return driver.update(step)
  const field = fields[fieldAt(step)]
  setInput.call(field, inputAt(step))
  field.dispatchEvent(new Event('input', { bubbles: true }))
  return driver.settle()
}
export function dispose() {
  fields = undefined
  driver.dispose()
  driver = undefined
  assert(!host.firstChild, 'host not empty after unmount')
}
function checkTree(node, depth) {
  assert(node?.localName === (depth ? 'div' : 'span'), 'unexpected tree element')
  assert(node.childElementCount === (depth ? 4 : 0), 'unexpected branch width')
  if (depth) for (const child of node.children) checkTree(child, depth - 1)
}

// Check every value, shape and element identity separately from measurements.
export async function verify(scene, steps) {
  mount(scene)
  assert(host.childElementCount === 1, 'wrong number of roots')
  const root = host.firstElementChild
  const nodes = [...host.querySelectorAll('span')]
  const count = scene === 'tree' ? LEAF_COUNT : FIELD_COUNT
  assert(nodes.length === count, 'wrong number of values')
  if (scene === 'tree') checkTree(root, 5)
  else if (scene === 'deep')
    assert(root.localName === 'div' && root.childElementCount === count, 'wrong records')
  else
    assert(
      root.localName === 'form' && root.childElementCount === count && fields.length === count,
      'wrong form',
    )
  const inputs = fields && [...fields]
  const expected = Array(count).fill(fields ? '' : '0')
  for (let step = 0; step <= steps; step++) {
    if (step) {
      await update(step)
      if (fields) expected[fieldAt(step)] = inputAt(step)
      else if (scene === 'tree') expected[leafAt(step)] = String(step)
      else
        changeRecords(step, (i, value) => {
          expected[i] = value
        })
    }
    const current = host.querySelectorAll('span')
    assert(current.length === count, 'changed number of nodes')
    for (let i = 0; i < count; i++) {
      if (fields) {
        const input = inputs[i]
        assert(
          input === fields[i] &&
            input.type === 'text' &&
            input.parentNode.localName === 'label' &&
            input.nextElementSibling === nodes[i] &&
            input.value === expected[i],
          'wrong input at ' + i,
        )
      }
      if (
        nodes[i] !== current[i] ||
        current[i].textContent !== (fields ? validate(expected[i]) : expected[i])
      )
        throw Error('wrong node or value at ' + scene + '/' + step + '/' + i)
    }
  }
  dispose()
}

export async function measure(scene, steps) {
  void host.offsetHeight
  const start = performance.now()
  mount(scene)
  const mounted = performance.now() - start
  void host.offsetHeight
  const commit = [],
    layout = []
  for (let step = 1; step <= steps; step++) {
    const t = performance.now()
    await update(step)
    const done = performance.now()
    void host.offsetHeight
    layout.push(performance.now() - t)
    commit.push(done - t)
  }
  const stop = performance.now()
  dispose()
  const unmount = performance.now() - stop
  void host.offsetHeight
  return { mount: mounted, commit, layout, unmount }
}
export async function finish() {
  await update(1)
  dispose()
}
export async function churn(n) {
  for (let cycle = 0; cycle < n; cycle++) {
    for (const scene of ['tree', 'deep', 'form']) {
      mount(scene)
      await update(1)
      await update(2)
      dispose()
    }
    // Let deferred component teardown, scheduler work and browser tasks complete.
    await new Promise((resolve) => setTimeout(resolve, 0))
  }
}
export async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 24))
  void host.offsetHeight
}

let tick = 0
export async function sustain(steps) {
  for (let i = 0; i < steps; i++) {
    await update(++tick)
    if (tick % 100 === 0) await new Promise((resolve) => setTimeout(resolve, 0))
  }
}
export function verifySustained() {
  const nodes = host.querySelectorAll('span')
  assert(nodes.length === FIELD_COUNT, 'wrong live row count')
  for (let i = 0; i < nodes.length; i++)
    assert(
      nodes[i].textContent === String(tick - ((tick - (i % 20) + 20) % 20)),
      'stale live record',
    )
}
