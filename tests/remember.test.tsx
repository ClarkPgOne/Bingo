import { afterEach, expect, it, vi } from 'vitest'
import { mount, nextTick } from 'bingox'
import { createContext, inject, provide } from 'bingox/components'
import { ErrorBoundary } from 'bingox/errors'
import { remember, Remember } from 'bingox/memory'

afterEach(() => {
  sessionStorage.clear()
  localStorage.clear()
  vi.useRealTimers()
})

it('remembers only included fields across disposal and isolates independent scopes', async () => {
  function Inventory() {
    let page = 1
    let other = 0
    return (
      <button
        onClick={() => {
          page++
          other++
        }}
      >
        {page}/{other}
      </button>
    )
  }
  function App() {
    let open = true
    return (
      <section>
        <button onClick={() => (open = !open)}>Toggle</button>
        {open && (
          <Remember id="inventory" include={['page']}>
            <Inventory />
          </Remember>
        )}
        <Remember id="other">
          <Inventory />
        </Remember>
      </section>
    )
  }
  const host = document.createElement('div')
  const stop = mount(App, host)
  const [toggle, old] = host.querySelectorAll('button')
  old.click()
  toggle.click()
  await nextTick()
  expect(host.contains(old)).toBe(false)
  toggle.click()
  await nextTick()
  const buttons = host.querySelectorAll('button')
  expect(buttons[1].textContent).toBe('2/0')
  expect(buttons[2].textContent).toBe('1/0')
  stop()
})

it('distinguishes simultaneous instances and snapshots a change before the next tick', () => {
  function Item() {
    let qty = remember(1)
    return <button onClick={() => qty++}>{qty}</button>
  }
  const host = document.createElement('div')
  const view = () => (
    <section>
      <Item />
      <Item />
    </section>
  )
  const first = mount(view, host)
  host.querySelectorAll('button')[1].click()
  first()
  const second = mount(view, host)
  expect(host.textContent).toBe('12')
  second()
})

it.each(['memory', 'local', 'session'] as const)(
  'persists nested edits with a TTL in %s storage',
  (storage) => {
    vi.useFakeTimers()
    function Item() {
      let order = remember({ quantity: 1 }, { key: 'cart-' + storage, ttl: '1m', storage })
      return <button onClick={() => order.quantity++}>{order.quantity}</button>
    }
    const host = document.createElement('div')
    const first = mount(Item, host)
    host.querySelector('button')!.click()
    first()
    const second = mount(Item, host)
    expect(host.textContent).toBe('2')
    second()
    vi.advanceTimersByTime(60001)
    const third = mount(Item, host)
    expect(host.textContent).toBe('1')
    third()
  },
)

it('saves a scroll position and cancels a pending restore on disposal', () => {
  vi.useFakeTimers()
  const scroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const top = vi.spyOn(window, 'scrollY', 'get').mockReturnValue(104)
  const view = () => (
    <Remember id="scroll-restoration" scroll>
      <div />
    </Remember>
  )
  const host = document.createElement('div')
  const first = mount(view, host)
  window.dispatchEvent(new Event('scroll'))
  first()
  top.mockReturnValue(0)
  const second = mount(view, host)
  vi.advanceTimersByTime(30)
  expect(scroll).toHaveBeenCalledWith(0, 104)
  second()
  const third = mount(view, host)
  third()
  vi.advanceTimersByTime(30)
  expect(scroll).toHaveBeenCalledTimes(1)
})
it('switches scopes when the identity changes and restores only the matching record', async () => {
  function Draft() {
    let title = 'new'
    let count = remember(0)
    return (
      <button
        onClick={() => {
          title = 'edited'
          count++
        }}
      >
        {title}/{count}
      </button>
    )
  }
  function Editor() {
    let account = 'A'
    return (
      <section>
        <button onClick={() => (account = account === 'A' ? 'B' : 'A')}>Switch</button>
        <Remember id={account}>
          <Draft />
        </Remember>
      </section>
    )
  }
  const host = document.createElement('div')
  const stop = mount(Editor, host)
  const [toggle, edit] = host.querySelectorAll('button')
  edit.click()
  toggle.click()
  await nextTick()
  expect(host.textContent).toBe('Switchnew/0')
  toggle.click()
  await nextTick()
  expect(host.textContent).toBe('Switchedited/1')
  stop()
})

it('never automatically snapshots a password-bound field, even when included', () => {
  function Login() {
    let password = ''
    return <input type="password" bind:value={password} debounce={0} />
  }
  const view = () => (
    <Remember id="login" storage="local" include={['password']}>
      <Login />
    </Remember>
  )
  const host = document.createElement('div')
  const stop = mount(view, host)
  const input = host.querySelector('input')!
  input.value = 'test-only'
  input.dispatchEvent(new Event('input'))
  stop()
  expect(localStorage.length).toBe(0)
  const again = mount(view, host)
  expect(host.querySelector('input')!.value).toBe('')
  again()
})

it('ignores invalid nested snapshots and reserved object keys', () => {
  function Editor() {
    let rows = remember([{ amount: 2 }], { key: 'rows', storage: 'local' })
    return <button onClick={() => rows[0].amount++}>{rows[0].amount}</button>
  }
  const host = document.createElement('div')
  const stop = mount(Editor, host)
  host.querySelector('button')!.click()
  stop()
  const key = localStorage.key(0)!
  for (const data of [
    '[null]',
    '[{"amount":"0"}]',
    '[{"amount":1e999}]',
    '[{"amount":4,"__proto__":{}}]',
  ]) {
    localStorage.setItem(key, JSON.stringify({ data, expires: 0 }))
    const again = mount(Editor, host)
    expect(host.textContent).toBe('2')
    again()
  }
})

it('keeps the view usable when serialization fails and persists later valid changes', async () => {
  function Editor() {
    let draft = remember<{ value: number | bigint }>(
      { value: 1n },
      { key: 'unsupported', storage: 'session' },
    )
    return <button onClick={() => (draft.value = 4)}>{String(draft.value)}</button>
  }
  const host = document.createElement('div')
  const stop = mount(Editor, host)
  host.querySelector('button')!.click()
  await nextTick()
  expect(host.textContent).toBe('4')
  stop()
  expect(sessionStorage.length).toBe(1)
})
it('allows an application validator to enforce bounds on a persisted value', () => {
  function Page() {
    let page = remember(1, {
      key: 'page',
      storage: 'session',
      validate: (value) => typeof value === 'number' && value >= 1 && value <= 10,
    })
    return <button onClick={() => (page = 11)}>{page}</button>
  }
  const host = document.createElement('div')
  const stop = mount(Page, host)
  host.querySelector('button')!.click()
  stop()
  const again = mount(Page, host)
  expect(host.textContent).toBe('1')
  again()
})

it('keeps live edits and completes disposal when storage rejects a write', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
  function Page() {
    let page = remember(1, { key: 'full', storage: 'local' })
    return <button onClick={() => page++}>{page}</button>
  }
  const host = document.createElement('div')
  const stop = mount(Page, host)
  host.querySelector('button')!.click()
  await nextTick()
  expect(host.textContent).toBe('2')
  expect(stop).not.toThrow()
})
it('tracks a conditional child and restores its fields on re-entry', async () => {
  function Counter() {
    let clicks = 0
    return <button onClick={() => clicks++}>{clicks}</button>
  }
  function Page() {
    let visible = true
    return (
      <section>
        <button onClick={() => (visible = !visible)}>Toggle</button>
        <Remember id="conditional">{visible && <Counter />}</Remember>
      </section>
    )
  }
  const host = document.createElement('div')
  const stop = mount(Page, host)
  const [toggle, count] = host.querySelectorAll('button')
  count.click()
  toggle.click()
  await nextTick()
  expect(host.textContent).toBe('Toggle')
  toggle.click()
  await nextTick()
  expect(host.textContent).toBe('Toggle1')
  stop()
})

it('propagates the memory scope through a deferred child', () => {
  function Counter() {
    let clicks = 0
    return <button onClick={() => clicks++}>{clicks}</button>
  }
  const view = () => <Remember id="deferred">{() => <Counter />}</Remember>
  const host = document.createElement('div')
  const stop = mount(view, host)
  host.querySelector('button')!.click()
  stop()
  const again = mount(view, host)
  expect(host.textContent).toBe('1')
  again()
})

it('keeps field restoration separate from user keys through providers and boundaries', async () => {
  const theme = createContext('light')
  function Editor() {
    let count = 0
    let scratch = 0
    const label = inject('remember', '')
    const color = theme.use()
    return (
      <button
        onClick={() => {
          count++
          scratch++
        }}
      >
        {label}/{color}/{count}/{scratch}
      </button>
    )
  }
  function Settings() {
    provide('remember', 'user')
    theme.provide('dark')
    return (
      <ErrorBoundary fallback={() => 'error'}>
        <Editor />
      </ErrorBoundary>
    )
  }
  const host = document.createElement('div')
  const view = () => (
    <Remember id="provider-boundary" include={['count']}>
      <Settings />
    </Remember>
  )
  const stop = mount(view, host)
  host.querySelector('button')!.click()
  await nextTick()
  expect(host.textContent).toBe('user/dark/1/1')
  stop()
  const dispose = mount(view, host)
  expect(host.textContent).toBe('user/dark/1/0')
  dispose()
})
