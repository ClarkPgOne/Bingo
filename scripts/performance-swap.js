import { create } from 'virtual:driver'
import { label } from '../benchmarks/compare/model.js'

export function swap(rounds) {
  if (!Number.isSafeInteger(rounds) || rounds <= 0 || rounds % 2 !== 1)
    throw Error('Expected an odd swap batch')
  const host = document.getElementById('app')
  const count = 10000
  const keys = Array.from({ length: count }, (_, i) => 'row-' + (i * 37 + 17))
  const driver = create(host, count, keys)
  try {
    const list = host.firstElementChild
    const rows = Array.from(list.children)
    function check(flipped) {
      if (list !== host.firstElementChild || list.childElementCount !== count)
        throw Error('Invalid list')
      let row = list.firstElementChild
      for (let i = 0; i < count; i++, row = row.nextElementSibling) {
        const index = flipped && (i === 0 || i === count - 1) ? count - 1 - i : i
        if (row !== rows[index] || row.textContent !== label(index))
          throw Error('Invalid swap at ' + i)
      }
    }
    check(false)
    for (let i = 0; i < 8; i++) driver.swap()
    check(false)
    void host.offsetHeight
    const start = performance.now()
    for (let i = 0; i < rounds; i++) driver.swap()
    const elapsed = performance.now() - start
    check(true)
    driver.swap()
    check(false)
    return elapsed / rounds
  } finally {
    driver.dispose()
    if (host.firstChild) throw Error('Retained root')
  }
}
