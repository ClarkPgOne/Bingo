import { describe, expect, it, vi } from 'vitest'
import { compile } from '@bingo/compiler'
import { derived, effect, mount, nextTick, untrack } from '@bingo/core'
import { deepSignal, reactive } from '@bingo/store'
import bingo from '@bingo/vite-plugin'

describe('automatic state', () => {
  it('batches nested writes and follows a replacement array through two calculations', async () => {
    const seen: number[] = []
    const setup = vi.fn()
    const immediate = vi.fn()
    type Item = { price: number; quantity: number }
    function Shop() {
      'use bingo'
      setup()
      let products: Item[] = [] as Item[]
      let discount = 1
      const subtotal = products.reduce((sum, item) => sum + item.price * item.quantity, 0)
      const price = subtotal * discount
      const label = `Total ${price}`
      effect(() => {
        seen.push(price)
      })
      return (
        <main>
          <button
            onClick={() => {
              products.push({ price: 4, quantity: 2 }, { price: 10, quantity: 1 })
              discount = 0.5
              immediate(price)
            }}
          >
            Add
          </button>
          <button
            onClick={() => {
              products[1].quantity++
              products.splice(0, 1)
            }}
          >
            Edit
          </button>
          <button
            onClick={() => {
              products = [{ price: 7, quantity: 2 }]
            }}
          >
            Replace
          </button>
          <button onClick={() => products[0].quantity++}>More</button>
          <p>{label}</p>
        </main>
      )
    }
    const host = document.createElement('div')
    const dispose = mount(Shop, host)
    const buttons = host.querySelectorAll('button')
    const p = host.querySelector('p')!
    const totals = [0, 9, 10, 7, 10.5]
    for (const [i, button] of buttons.entries()) {
      expect(p.textContent).toBe('Total ' + totals[i])
      button.click()
      if (i === 0) expect(immediate).toHaveBeenCalledWith(9)
      await nextTick()
    }
    expect(p.textContent).toBe('Total 10.5')
    expect(setup).toHaveBeenCalledTimes(1)
    expect(seen).toEqual(totals)
    dispose()
    buttons[3].click()
    await nextTick()
    expect(seen).toEqual(totals)
  })

  it('changes branches, preserves aliases and respects shadowed parameter bindings', async () => {
    const seen: number[] = []
    function Page() {
      'use bingo'
      let first = { user: { n: 1 } } satisfies { user: { n: number } }
      const other = { user: { n: 5 } }
      let useFirst = true
      const snapshot = first
      const selected = useFirst ? first.user.n : other.user.n
      const double = derived(() => selected * 2)
      const extra = double + 1
      const original = untrack(() => selected)
      const shadow = (selected: number) => selected + 1
      effect(() => {
        seen.push(extra)
      })
      return (
        <main>
          <button
            onClick={() => {
              first = { user: { n: 2 } }
            }}
          >
            Replace
          </button>
          <button onClick={() => first.user.n++}>Increment</button>
          <button
            onClick={() => {
              useFirst = false
            }}
          >
            Switch
          </button>
          <button onClick={() => other.user.n++}>Other</button>
          <p>
            {snapshot.user.n} {original} {extra} {shadow(4)}
          </p>
        </main>
      )
    }
    const host = document.createElement('div')
    const dispose = mount(Page, host)
    const buttons = host.querySelectorAll('button')
    for (const index of [0, 1, 2, 1, 3]) {
      buttons[index].click()
      await nextTick()
    }
    expect(seen).toEqual([3, 5, 7, 11, 13])
    expect(host.querySelector('p')!.textContent).toBe('1 1 13 5')
    dispose()
  })

  it('retains ordinary snapshots and leaves impure calls in setup', async () => {
    const run = vi.fn((n: number) => n * 2)
    function Counter() {
      'use bingo'
      let count = 1
      const snapshot = count
      const result = run(count)
      const label = count + 1
      return (
        <button onClick={() => count++}>
          {snapshot} {result} {label}
        </button>
      )
    }
    const host = document.createElement('div')
    const dispose = mount(Counter, host)
    host.querySelector('button')!.click()
    await nextTick()
    expect(host.textContent).toBe('1 2 3')
    expect(run).toHaveBeenCalledTimes(1)
    dispose()
  })

  it('preserves canonical proxy identity and handles non-object replacements', async () => {
    const source = { n: 1 }
    const ref = deepSignal<typeof source | null>(source)
    const seen: (number | undefined)[] = []
    const stop = effect(() => {
      seen.push(ref.value?.n)
    })
    expect(ref.value).toBe(reactive(source))
    ref.value = reactive(source)
    await nextTick()
    expect(seen).toEqual([1])
    ref.value = null
    await nextTick()
    ref.value = { n: 2 }
    await nextTick()
    reactive(source).n = 3
    await nextTick()
    expect(seen).toEqual([1, undefined, 2])
    stop()
  })
})

const sample = 'function App(){let x = [2];const n=x[0]*2;return <div>{n}</div>}'
it('scopes directives to a component or module and supports custom helper paths', () => {
  const normal = compile(sample).code
  expect(normal).not.toMatch(/@bingo\/store|computed/)
  expect(normal).toContain('x.value[0] * 2')
  const scoped = compile(sample + sample.replace('App(){', "Other(){'use bingo';")).code
  expect(scoped.match(/_bg_deepSignal\(/g)).toHaveLength(1)
  expect(scoped.match(/_bg_computed\(/g)).toHaveLength(1)
  const enabled = compile("'use strict';'use bingo';" + sample, {
    runtime: 'my-ui',
    store: 'my-data',
  }).code
  expect(enabled).toContain('use strict')
  expect(enabled).not.toMatch(/use bingo|@bingo\//)
  expect(enabled).toContain('my-ui')
  expect(enabled).toContain('my-data')
  expect(compile(sample, { automatic: true }).code).toContain('deepSignal')
  expect(
    compile('function A(){let n=2; const x=n*2; return <i>{x}</i>}', { automatic: true }).code,
  ).not.toContain('@bingo/store')
})

it('skips calls, mutations, callback blocks, module declarations and forward references', () => {
  const code = compile(`'use bingo'
    const global = {n:0}
    function App(){
      let n = 1
      const rows = [2]
      let custom = {reduce: save}
      const notAnArray = custom.reduce((a,b)=>a+b,0)
      const snap = n
      const value = ++n
      const log = save(n)
      const later = n * rate
      const rate = 2
      const block = rows.reduce((a,b)=>{return a+b},0)
      const call = rows.reduce((a,b)=>a+get(b),0)
      const write = rows.reduce((a,b)=>n+=b,0)
      const other = global.n + n
      const nested = () => { const row = {}; return row }
      return <div>{n}</div>
    }`).code
  expect(code).not.toContain('computed')
  expect(code.match(/_bg_reactive\(/g)).toHaveLength(1)
})

it.each([
  ['n++', 'BINGO_DERIVED_WRITE'],
  ['return <input bind:value={n}/>', 'BINGO_DERIVED_BINDING'],
])('rejects %s on inferred calculations', (statement, code) => {
  expect(() =>
    compile("function App(){'use bingo';let x=1; const n=x*2;" + statement + '}'),
  ).toThrowError(expect.objectContaining({ diagnostic: expect.objectContaining({ code }) }))
})

it('passes the option and located errors through the Vite transform', () => {
  const plugin = bingo({ automatic: true })
  const transform = plugin.transform as (src: string, id: string) => { code: string } | null
  expect(transform(sample, '/App.tsx')?.code).toContain('deepSignal')
  expect(transform(sample, '/App.tsx?raw')).toBeNull()
  const error = vi.fn(() => {
    throw Error('stopped')
  })
  expect(() =>
    transform.call({ error }, 'const A = () => <input\n bind:bad={x}/>', '/App.tsx'),
  ).toThrow('stopped')
  expect(error).toHaveBeenCalledWith(
    expect.objectContaining({ message: expect.stringMatching(/BINGO_BINDING[\s\S]*writable/) }),
    { line: 2, column: 1 },
  )
})
