import { expect, it, vi } from 'vitest'
import { computed, createRoot, mount, nextTick, signal } from 'bingox'
import { reactive } from '@bingox/store'
import { sumBy, avgBy, countBy, groupBy } from 'bingox/compute'
import { compile } from '@bingox/compiler'

it('updates only changed selectors with ten thousand rows and reads synchronously', async () => {
  const calls = vi.fn((item: { price: number; qty: number }) => item.price * item.qty)
  const host = document.createElement('div')
  function Table() {
    'use bingox'
    let rows: { id: number; price: number; qty: number }[] = []
    rows = Array.from({ length: 10000 }, (_, id) => ({ id, price: 12, qty: 1 }))
    const total = sumBy(rows, calls)
    const doubled = total * 2
    function batch() {
      for (let i = 0; i < 100; i++) rows[i].qty++
      expect(total).toBe(121212)
    }
    return (
      <main>
        <button onClick={() => rows[5000].qty++}>One</button>
        <button onClick={batch}>Batch</button>
        <button onClick={() => rows[0].id++}>Other</button>
        <button onClick={() => (rows = [{ id: 1, price: 2, qty: 3 }])}>Replace</button>
        <output>
          {total}/{doubled}
        </output>
      </main>
    )
  }
  const stop = mount(Table, host)
  const out = host.querySelector('output')!
  expect(out.textContent).toBe('120000/240000')
  expect(calls).toHaveBeenCalledTimes(10000)
  const buttons = host.querySelectorAll('button')
  const results = [120012, 121212, 121212, 6]
  for (const [index, n] of [1, 100, 0, 1].entries()) {
    calls.mockClear()
    buttons[index].click()
    await nextTick()
    expect(calls).toHaveBeenCalledTimes(n)
    expect(out.textContent).toBe(results[index] + '/' + results[index] * 2)
  }
  stop()
})

it('reconciles moves, repeated references, removals, shared dependencies and empty inputs', () => {
  createRoot((dispose) => {
    const a = { price: 2, tag: 'red' }
    const b = { price: 3, tag: 'blue' }
    const rows = reactive([a, b, a])
    const factor = signal(1)
    const read = vi.fn((item: typeof a) => item.price * factor.value)
    const sum = sumBy.track(() => rows, read)
    const count = countBy.track(
      () => rows,
      (row) => row.price > 2,
    )
    const average = avgBy.track(
      () => rows,
      (row) => row.price,
    )
    const groups = groupBy.track(
      () => rows,
      (row) => row.tag,
    )
    expect(sum.value).toBe(7)
    expect(read).toHaveBeenCalledTimes(2)
    expect(average.value).toBe(7 / 3)
    expect(count.value).toBe(1)
    expect(groups.value.get('red')).toHaveLength(2)
    const first = rows[0]
    first.price = 5
    first.tag = 'blue'
    expect(count.value).toBe(3)
    expect(average.value).toBe(13 / 3)
    expect(groups.value.get('blue')).toEqual(rows)
    expect(sum.value).toBe(13)
    expect(read).toHaveBeenCalledTimes(3)
    rows.splice(1, 1)
    rows.push({ price: 7, tag: 'red' })
    rows.reverse()
    expect(sum.value).toBe(17)
    expect([...groups.value.keys()]).toEqual(['red', 'blue'])
    rows.length = 1
    expect(sum.value).toBe(7)
    read.mockClear()
    first.price = 8
    expect(sum.value).toBe(7)
    expect(read).not.toHaveBeenCalled()
    factor.value = 3
    expect(sum.value).toBe(21)
    rows.pop()
    expect(sum.value).toBe(0)
    expect(average.value).toBeNaN()
    expect(count.value).toBe(0)
    expect(groups.value.size).toBe(0)
    dispose()
  })
})

it('preserves ordered floating point sums and recovers from selector errors', () => {
  createRoot((dispose) => {
    const rows = reactive([{ n: 0.1 }, { n: 0.2 }, { n: Infinity }])
    const total = sumBy.track(
      () => rows,
      (row) => {
        if (row.n < 0) throw new Error('negative')
        return row.n
      },
    )
    const result = computed(() => total.value)
    expect(result.value).toBe(Infinity)
    rows[2].n = 0.4
    expect(result.value).toBe(0.1 + 0.2 + 0.4)
    rows[0].n = -1
    expect(() => result.value).toThrow('negative')
    rows[0].n = 3
    expect(result.value).toBe(3 + 0.2 + 0.4)
    dispose()
  })
})

it('recognizes named imports and rejects writes to aggregates', () => {
  const code =
    "import {sumBy as sum} from 'bingox/compute'; function App(){let rows=[];const total=sum(rows,r=>r.n);"
  expect(compile(code + 'return <p>{total}</p>}').code).toContain('sum.track(')
  expect(() => compile(code + 'return <input bind:number={total}/>}')).toThrow(/derived/)
  expect(compile('function App(){const x=sumBy(a,b);return <p>{x}</p>}').code).not.toContain(
    '.track(',
  )
})
it('distinguishes signed zero and uses a consistent snapshot for getter-backed rows', () => {
  createRoot((dispose) => {
    const signed = countBy.track(
      () => [-0, 0, -0],
      (value) => Object.is(value, -0),
    )
    expect(signed.value).toBe(2)
    const rows = [{ n: 0 }]
    let reads = 0
    Object.defineProperty(rows, 0, { get: () => ({ n: ++reads }) })
    const groups = groupBy.track(
      () => rows,
      (row) => row.n,
    )
    expect(groups.value.get(1)).toEqual([{ n: 1 }])
    expect(reads).toBe(1)
    dispose()
  })
})
it('agrees with a full recomputation across mixed structural changes and shared rows', () => {
  createRoot((dispose) => {
    let seed = 13
    function pick(size: number) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % size
    }
    const rows = reactive([{ n: 1 }, { n: 3 }])
    const total = sumBy.track(
      () => rows,
      (row) => row.n,
    )
    const average = avgBy.track(
      () => rows,
      (row) => row.n,
    )
    const count = countBy.track(
      () => rows,
      (row) => row.n > 0,
    )
    const groups = groupBy.track(
      () => rows,
      (row) => Math.sign(row.n),
    )
    for (let step = 0; step < 500; step++) {
      const index = pick(rows.length || 1)
      const n = (pick(200) - 100) / (step % 7 === 0 ? 10 : 1)
      switch (rows.length ? pick(7) : 0) {
        case 0:
          rows.push({ n })
          break
        case 1:
          rows[index].n = n
          break
        case 2:
          rows[index] = { n }
          break
        case 3:
          rows.push(rows[index])
          break
        case 4:
          rows.reverse()
          break
        case 5:
          rows.splice(index, 1)
          break
        case 6:
          rows.length = index
          break
      }
      const sum = rows.reduce((acc, row) => acc + row.n, 0)
      expect(total.value).toBe(sum)
      expect(average.value).toBe(sum / rows.length)
      expect(count.value).toBe(rows.filter((row) => row.n > 0).length)
      const expected = new Map<number, typeof rows>()
      for (const row of rows) {
        const key = Math.sign(row.n)
        if (!expected.has(key)) expected.set(key, [])
        expected.get(key)!.push(row)
      }
      expect([...groups.value]).toEqual([...expected])
    }
    dispose()
    rows.push({ n: 9 })
    expect(total.value).toBe(rows.reduce((acc, row) => acc + row.n, 0))
  })
})
