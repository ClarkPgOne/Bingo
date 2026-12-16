import { afterEach, expect, it, vi } from 'vitest'
import { mount, nextTick } from 'bingox'
import { defineBinding, queryParam } from 'bingox/forms'
import { compile } from '@bingox/compiler'

function input(node: HTMLInputElement, text: string) {
  node.value = text
  node.dispatchEvent(new Event('input', { bubbles: true }))
}
afterEach(() => {
  document.body.replaceChildren()
  history.replaceState(null, '', '/')
  vi.useRealTimers()
})

it('keeps partial input, checks ranges, formats integer cents and accepts a local codec', async () => {
  const percent = defineBinding({
    format: (value: number) => String(value * 100) + '%',
    parse: (text: string) => parseFloat(text) / 100,
  })
  function App() {
    let amount = 1205
    let quantity = 1
    let rate = 0.5
    return (
      <section>
        <input bind:money={amount} currency="USD" />
        <input bind:number={quantity} min="1" max="8" />
        <input bind:percent={rate} />
        <output>
          {amount}/{quantity}/{rate}
        </output>
      </section>
    )
  }
  const host = document.createElement('div')
  document.body.append(host)
  const stop = mount(App, host)
  const [money, qty, pct] = host.querySelectorAll('input')
  const output = host.querySelector('output')!
  expect(money.value).toBe('$12.05')
  expect(money.hasAttribute('currency')).toBe(false)
  money.focus()
  expect(money.value).toBe('12.05')
  input(money, '15.')
  input(qty, '9')
  await nextTick()
  expect(money.value).toBe('15.')
  expect(qty.validity.customError).toBe(true)
  expect(output.textContent).toBe('1205/1/0.5')
  input(money, '19.99')
  input(qty, '3')
  input(pct, '85')
  await nextTick()
  expect(output.textContent).toBe('1999/3/0.85')
  money.blur()
  expect(money.value).toBe('$19.99')
  expect(qty.validity.valid).toBe(true)
  pct.dispatchEvent(new Event('blur'))
  expect(pct.value).toBe('85%')
  stop()
})

it('debounces committed text, cancels stale timers on teardown and respects IME composition', async () => {
  vi.useFakeTimers()
  const changed = vi.fn()
  function Search() {
    let term = ''
    return (
      <div>
        <input bind:value={term} debounce={300} />
        <output>{changed(term)}</output>
      </div>
    )
  }
  const host = document.createElement('div')
  const stop = mount(Search, host)
  const field = host.querySelector('input')!
  field.dispatchEvent(new Event('compositionstart'))
  input(field, 'a')
  vi.advanceTimersByTime(350)
  await nextTick()
  expect(changed).toHaveBeenCalledTimes(1)
  field.dispatchEvent(new Event('compositionend'))
  input(field, 'ab')
  vi.advanceTimersByTime(299)
  await nextTick()
  expect(changed).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(1)
  await nextTick()
  expect(changed).toHaveBeenLastCalledWith('ab')
  input(field, 'abc')
  stop()
  expect(vi.getTimerCount()).toBe(0)
})

it.each(['/list?x=1&p=3#anchor', '/app#/list?x=1&p=3'])(
  'synchronizes URL fields for %s',
  async (url) => {
    history.replaceState({ app: 'ok' }, '', url)
    function Filters() {
      let page = queryParam('p', 1)
      let other = queryParam('p', 1)
      return (
        <button onClick={() => page++}>
          {page}/{other}
        </button>
      )
    }
    const host = document.createElement('div')
    const stop = mount(Filters, host)
    expect(host.textContent).toBe('3/3')
    host.querySelector('button')!.click()
    await nextTick()
    expect(host.textContent).toBe('4/4')
    expect(location.href).toContain(url.replace('p=3', 'p=4'))
    expect(history.state).toEqual({ app: 'ok' })
    history.replaceState(null, '', url.replace('p=3', 'p=bad'))
    window.dispatchEvent(new Event('popstate'))
    await nextTick()
    expect(host.textContent).toBe('1/1')
    stop()
  },
)

it('rejects ambiguous models, unsupported controls and unknown codecs', () => {
  for (const tag of [
    'input bind:money={n} bind:value={n}',
    'input type="file" bind:number={n}',
    'input bind:missing={n}',
    'div bind:money={n}',
  ])
    expect(() => compile('function App(){let n=0;return <' + tag + '/>}')).toThrow()
})
it('drops delayed edits after changing records, including equal values and synchronous blur', async () => {
  vi.useFakeTimers()
  function Editor() {
    'use bingox'
    let index = 0
    let rows = [{ text: 'same' }, { text: 'same' }]
    return (
      <section>
        <input bind:value={rows[index].text} debounce={50} />
        <button onClick={() => (index = 1 - index)}>Switch</button>
        <output>
          {rows[0].text}/{rows[1].text}
        </output>
      </section>
    )
  }
  const host = document.createElement('div')
  const stop = mount(Editor, host)
  const field = host.querySelector('input')!
  for (const blur of [true, false]) {
    input(field, 'draft')
    host.querySelector('button')!.click()
    if (blur) field.dispatchEvent(new Event('blur'))
    await nextTick()
    vi.advanceTimersByTime(100)
    await nextTick()
    expect(host.querySelector('output')!.textContent).toBe('same/same')
    expect(field.value).toBe('same')
  }
  stop()
})

it('round-trips exact minor units at the safe integer boundary', async () => {
  function Price() {
    let cents = 9007199254740990
    return (
      <section>
        <input bind:money={cents} />
        <output>{cents}</output>
      </section>
    )
  }
  const host = document.createElement('div')
  document.body.append(host)
  const stop = mount(Price, host)
  const field = host.querySelector('input')!
  expect(field.value).toBe('$90,071,992,547,409.90')
  field.focus()
  expect(field.value).toBe('90071992547409.90')
  input(field, '-90071992547409.90')
  field.blur()
  await nextTick()
  expect(field.value).toBe('-$90,071,992,547,409.90')
  expect(host.querySelector('output')!.textContent).toBe('-9007199254740990')
  stop()
})

it('rejects password binding to explicit storage or query state at compile time', () => {
  for (const code of [
    "import {remember} from 'bingox/memory'; function Login(){ let secret=remember('');return <input type='password' bind:value={secret}/>}",
    "import {queryParam as param} from 'bingox/forms'; function Login(){ let secret=param('p','');return <input type='PASSWORD' bind:value={secret}/>}",
    "import {remember} from 'bingox/memory'; function Login(){ let form=remember({p:''});return <input type={'password'} bind:value={form.p}/>}",
  ])
    expect(() => compile(code)).toThrow(/password/i)
})
it('handles throwing codecs and rejects unsafe integers without changing the last valid data', async () => {
  const json = defineBinding({
    format: (n: number) => String(n),
    parse: (text: string): number => JSON.parse(text),
  })
  function Editor() {
    let n = 2
    let other = 3
    return (
      <section>
        <input bind:json={n} />
        <input bind:number={other} />
        <output>
          {n}/{other}
        </output>
      </section>
    )
  }
  const host = document.createElement('div')
  const stop = mount(Editor, host)
  const [a, b] = host.querySelectorAll('input')
  input(a, '{')
  input(b, '9007199254740993')
  await nextTick()
  expect(a.validity.customError && b.validity.customError).toBe(true)
  expect(host.querySelector('output')!.textContent).toBe('2/3')
  input(a, '4')
  input(b, '5')
  await nextTick()
  expect(a.validity.valid && b.validity.valid).toBe(true)
  expect(host.querySelector('output')!.textContent).toBe('4/5')
  stop()
})

it('clears an invalid parameter when assigning the default and preserves unrelated URL data', () => {
  history.replaceState(null, '', '/?p=bad&other=kept#test')
  function Page() {
    let page = queryParam('p', 1)
    return <button onClick={() => (page = 1)}>{page}</button>
  }
  const host = document.createElement('div')
  const stop = mount(Page, host)
  host.querySelector('button')!.click()
  expect(location.search + location.hash).toBe('?other=kept#test')
  stop()
})

it('excludes a directly bound password from debug tracing and hot restoration', () => {
  const source =
    'export default function Login(){let secret="";return <input type="password" bind:value={secret}/>}'
  const { code } = compile(source, { debug: true, hot: true })
  expect(code).toContain('_bg_signal("")')
  expect(code).not.toContain('Login:secret')
  expect(code).not.toContain('restore(')
})
it('creates a routable root hash when a hash field is edited before the first navigation', () => {
  history.replaceState(null, '', '/app')
  function Filters() {
    let term = queryParam('q', '', { mode: 'hash' })
    return <button onClick={() => (term = 'a+b')}>Apply</button>
  }
  const host = document.createElement('div')
  const stop = mount(Filters, host)
  host.querySelector('button')!.click()
  expect(location.hash).toBe('#/?q=a%2Bb')
  stop()
})
