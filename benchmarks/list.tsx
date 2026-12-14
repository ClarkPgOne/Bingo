import { For, mount, signal, flushSync } from '@bingo/core'

export const scenarios = [
  'Create rows',
  'Update every tenth row',
  'Swap first and last',
  'Remove all rows',
]
export interface Result {
  title: string
  bingo: number
  native: number
}
const range = (n: number) => Array.from({ length: n }, (_, i) => i)
const label = (id: number) => 'Bingo · ' + id
type Driver = { update: () => void; swap: () => void; dispose: () => void }

function framework(host: HTMLDivElement, ids: number[]): Driver {
  const rows = signal(ids.map((id) => ({ id, name: signal(label(id)) })))
  const dispose = mount(
    () => (
      <ul>
        <For each={rows.value} by={(row) => row.id}>
          {(row) => <li>{row().name.value}</li>}
        </For>
      </ul>
    ),
    host,
  )
  return {
    update() {
      for (let i = 0; i < ids.length; i += 10) rows.value[i].name.value += '!'
      flushSync()
    },
    swap() {
      const copy = [...rows.value]
      const last = copy.length - 1
      ;[copy[0], copy[last]] = [copy[last], copy[0]]
      rows.value = copy
      flushSync()
    },
    dispose,
  }
}

function vanilla(host: HTMLDivElement, ids: number[]): Driver {
  const list = document.createElement('ul')
  const rows = ids.map((id) => {
    const el = document.createElement('li')
    const name = document.createTextNode(label(id))
    el.appendChild(name)
    list.appendChild(el)
    return { el, name }
  })
  host.replaceChildren(list)
  return {
    update() {
      for (let i = 0; i < rows.length; i += 10) rows[i].name.data += '!'
    },
    swap() {
      const first = rows[0].el,
        last = rows[rows.length - 1].el
      list.insertBefore(last, first)
      list.appendChild(first)
    },
    dispose() {
      host.replaceChildren()
    },
  }
}

function measure(create: typeof framework, ids: number[]) {
  const host = document.createElement('div')
  const times: number[] = []
  function time<T>(work: () => T) {
    const start = performance.now()
    const value = work()
    times.push(performance.now() - start)
    return value
  }
  const driver = time(() => create(host, ids))
  const list = host.firstElementChild!
  const first = list.firstElementChild,
    last = list.lastElementChild
  if (!first || !last || list.childElementCount !== ids.length) throw Error('Unexpected row count')
  time(driver.update)
  if (first.textContent !== label(0) + '!' || last.textContent !== label(ids.length - 1))
    throw Error('Unexpected row text')
  time(driver.swap)
  if (list.firstElementChild !== last || list.lastElementChild !== first)
    throw Error('Row nodes were replaced')
  time(driver.dispose)
  if (host.childNodes.length) throw Error('Rows remain after unmount')
  return times
}

/** Same browser, detached DOM, no style/layout or paint. Alternate order to reduce warm-up bias. */
export async function runSuite(
  count: number,
  progress: (n: number) => void,
  abort: AbortSignal,
): Promise<Result[]> {
  const ids = range(count)
  const bingo: number[][] = [],
    native: number[][] = []
  for (let i = 0; i <= 5; i++) {
    progress(i)
    await new Promise((r) => setTimeout(r, 20))
    abort.throwIfAborted()
    const pair = i % 2 ? [framework, vanilla] : [vanilla, framework]
    for (const create of pair) {
      const result = measure(create, ids)
      if (i > 0) (create === framework ? bingo : native).push(result)
    }
  }
  const median = (samples: number[][], col: number) =>
    samples.map((row) => row[col]).sort((a, b) => a - b)[2]
  return scenarios.map((title, i) => ({
    title,
    bingo: median(bingo, i),
    native: median(native, i),
  }))
}
