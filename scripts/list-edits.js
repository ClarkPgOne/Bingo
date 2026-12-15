import { create } from 'virtual:driver'
import { label } from '../benchmarks/compare/model.js'

export function run({ kind, count, warmups, rounds }) {
  if (document.hidden || !crossOriginIsolated) throw Error('Expected an isolated foreground page')
  const host = document.getElementById('app')
  const keys = Array.from({ length: count }, (_, i) =>
    kind === 'string' ? 'row-' + (i * 37 + 17) : i,
  )
  const driver = create(host, count, keys)
  try {
    const list = host.firstElementChild
    const rows = [...list.children]
    const texts = rows.map((row) => row.firstChild)
    for (let i = 0; i < warmups; i++) driver.update()
    if (host.offsetHeight !== count * 20) throw Error('Bad initial list height')

    // Read the clock around the whole burst so each commit contains only driver work.
    const start = performance.now()
    for (let i = 0; i < rounds; i++) driver.update()
    const commitMs = performance.now() - start
    const height = host.offsetHeight
    const totalMs = performance.now() - start

    if (
      height !== count * 20 ||
      host.firstElementChild !== list ||
      list.children.length !== count ||
      rows.length !== count
    )
      throw Error('Invalid list')
    const suffix = '!'.repeat(warmups + rounds)
    for (let i = 0; i < count; i++) {
      if (
        rows[i] !== list.children[i] ||
        texts[i] !== rows[i].firstChild ||
        texts[i]?.nodeType !== Node.TEXT_NODE ||
        rows[i].textContent !== label(i) + (i % 10 === 0 ? suffix : '')
      )
        throw Error('Unexpected row at ' + i)
    }
    if (!(commitMs > 0 && totalMs >= commitMs)) throw Error('Invalid timings')
    return {
      commitMs,
      totalMs,
      commitPerUpdateMs: commitMs / rounds,
      totalPerUpdateMs: totalMs / rounds,
    }
  } finally {
    driver.dispose()
    if (host.childNodes.length) throw Error('Retained root')
  }
}
