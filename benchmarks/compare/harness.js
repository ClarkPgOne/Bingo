import { create } from 'virtual:driver'
import { label } from './model.js'

let keys
export function configure(n, stringKeys) {
  keys = Array.from({ length: n }, (_, i) => (stringKeys ? 'row-' + (i * 37 + 17) : i))
}
let driver
const host = document.getElementById('app')
function check(ok, message) {
  if (!ok) throw Error(message)
}
function layout() {
  return host.offsetHeight
}
export function mount(n) {
  check(!driver && !host.firstChild, 'dirty root')
  driver = create(host, n, keys)
}
export async function unmount() {
  await driver.dispose()
  driver = undefined
  check(!host.firstChild, 'unmount left children')
}
export async function change() {
  await driver.update()
  await driver.swap()
}

// Force a layout after each commit. No time spent on validation is included in either metric.
export async function measure(n) {
  const result = {}
  async function sample(key, work) {
    const start = performance.now()
    await work()
    const commit = performance.now() - start
    const height = layout()
    const total = performance.now() - start
    check(height === (key === 'unmount' ? 0 : 20 * n), key + ': unexpected list height ' + height)
    result[key] = { commit, total }
  }
  layout()
  await sample('mount', () => mount(n))
  const list = host.firstElementChild
  check(
    list?.tagName === 'UL' && host.childElementCount === 1 && list.childElementCount === n,
    'wrong list structure',
  )
  const rows = Array.from(list.children)
  for (let i = 0; i < n; i++)
    check(
      rows[i].tagName === 'LI' && rows[i].textContent === label(i),
      'incorrect initial row ' + i,
    )
  await sample('update', () => driver.update())
  function validate(swapped) {
    let el = list.firstElementChild
    for (let i = 0; i < n; i++, el = el.nextElementSibling) {
      const index = swapped && (i === 0 || i === n - 1) ? n - 1 - i : i
      check(el === rows[index], 'lost row identity at ' + i)
      check(
        el.textContent === label(index) + (index % 10 === 0 ? '!' : ''),
        'incorrect value at ' + i,
      )
    }
    check(!el && list === host.firstElementChild, 'extra nodes or replaced list')
  }
  validate(false)
  await sample('swap', () => driver.swap())
  validate(true)
  await sample('unmount', unmount)
  return result
}

// In a separate pass, count actual row insertions without timing observer overhead.
export async function countMoves(n) {
  mount(n)
  await driver.update()
  const observer = new MutationObserver(process)
  let moved = 0
  function process(records) {
    for (const record of records)
      for (const node of record.addedNodes) if (node.nodeType === 1) moved++
  }
  observer.observe(host.firstElementChild, { childList: true })
  await driver.swap()
  process(observer.takeRecords())
  observer.disconnect()
  await unmount()
  return moved
}
