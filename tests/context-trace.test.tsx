import { expect, it, vi } from 'vitest'
import { createRoot, mount, nextTick, effect, signal } from 'bingox'
import { createContext, traceContext, type ContextTraceEvent } from 'bingox/components'
import { renderToStringAsync, defer } from 'bingox/server'

it('traces compiled context setup and subsequent event updates without recording values', async () => {
  const Theme = createContext('secret default')
  const host = document.createElement('main')
  const events: ContextTraceEvent[] = []
  let stop!: () => void
  function Item() {
    const name = Theme.use()
    const set = Theme.useSetter()
    return <button onClick={() => set(name + '!')}>{name}</button>
  }
  function App() {
    stop = traceContext((event) => events.push(event))
    let theme = 'secret'
    Theme.provide(theme, (next) => {
      theme = next
    })
    return <Item />
  }
  const dispose = mount(App, host)
  try {
    const click = () => host.querySelector('button')!.click()
    click()
    await nextTick()
    expect(host.textContent).toBe('secret!')
    expect(events.map((e) => e.kind)).toEqual(['provide', 'consume', 'setter', 'update'])
    expect(
      events.every(
        (e) => e.writable && e.provider === events[0].provider && e.token === events[0].token,
      ),
    ).toBe(true)
    expect(JSON.stringify(events)).not.toContain('secret')
    stop()
    stop()
    click()
    await nextTick()
    expect(host.textContent).toBe('secret!!')
    expect(events).toHaveLength(4)
  } finally {
    dispose()
  }
})

it('distinguishes nearest providers, denied writers and defaults and releases the listener on disposal', () => {
  const K = createContext(0)
  const events: ContextTraceEvent[] = []
  let change!: (n: number) => void
  createRoot((dispose) => {
    traceContext((e) => events.push(e))
    K.use()
    K.provide(1, () => {})
    change = K.useSetter()
    K.provide(2)
    K.use()
    expect(() => K.useSetter()).toThrow(/read-only/)
    dispose()
  })
  change(42)
  expect(events.map((e) => e.kind)).toEqual([
    'consume',
    'provide',
    'setter',
    'provide',
    'consume',
    'setter',
  ])
  expect(events[0].provider).toBe(0)
  expect(events[1].provider).not.toBe(events[3].provider)
  expect(events[4].provider).toBe(events[3].provider)
  expect(events.map((e) => e.writable)).toEqual([false, true, true, false, false, false])
  expect(events.every((e) => e.token === events[0].token)).toBe(true)
})

it('isolates context traces while two server renders are pending', async () => {
  const K = createContext('fallback')
  const a = vi.fn()
  const b = vi.fn()
  let resume!: () => void
  const gate = new Promise<void>((resolve) => {
    resume = resolve
  })
  const render = (value: string, sink: (event: ContextTraceEvent) => void, wait: Promise<void>) =>
    renderToStringAsync(() => {
      traceContext(sink)
      K.provide(value)
      return defer(
        () => wait,
        () => K.use(),
      )
    })
  const first = render('a', a, gate)
  try {
    expect(await render('b', b, Promise.resolve())).toBe('b')
    expect(a.mock.calls.map(([e]) => e.kind)).toEqual(['provide'])
    expect(b.mock.calls.map(([e]) => e.kind)).toEqual(['provide', 'consume'])
  } finally {
    resume()
  }
  expect(await first).toBe('a')
  expect(a.mock.calls.map(([e]) => e.kind)).toEqual(['provide', 'consume'])
  expect(b).toHaveBeenCalledTimes(2)
})

it('keeps trace listeners out of reactive tracking and avoids recursive notifications', async () => {
  const K = createContext('fallback')
  const unrelated = signal(1)
  const log = vi.fn()
  const render = vi.fn()
  const dispose = createRoot((dispose) => {
    traceContext((event) => log(event.kind, K.use(), unrelated.value))
    effect(() => {
      render(K.use())
    })
    return dispose
  })
  try {
    unrelated.value++
    await nextTick()
    expect(render).toHaveBeenCalledTimes(1)
    expect(log).toHaveBeenCalledTimes(1)
  } finally {
    dispose()
  }
})

it('keeps overlapping roots and nested traces separate, even when a writer escapes setup', () => {
  const Token = createContext(0)
  const outer = vi.fn()
  const nested = vi.fn()
  function scope(log: typeof outer, value: number) {
    return createRoot((dispose) => {
      traceContext(log)
      Token.provide(value, () => {})
      const send = Token.useSetter()
      return { send, dispose }
    })
  }
  const first = scope(outer, 1)
  const second = scope(nested, 2)
  try {
    second.send(3)
    expect(outer).toHaveBeenCalledTimes(2)
    expect(nested).toHaveBeenCalledTimes(3)
    first.dispose()
    first.send(4)
    expect(outer).toHaveBeenCalledTimes(2)
    second.send(5)
    expect(nested).toHaveBeenCalledTimes(4)
  } finally {
    first.dispose()
    second.dispose()
  }
  const parent = vi.fn()
  const child = vi.fn()
  createRoot((dispose) => {
    traceContext(parent)
    Token.provide(1, () => {})
    createRoot((stop) => {
      traceContext(child)
      Token.use()
      Token.provide(2)
      Token.use()
      stop()
    })
    Token.use()
    expect(parent.mock.calls.map(([e]) => e.kind)).toEqual(['provide', 'consume'])
    expect(child.mock.calls.map(([e]) => e.kind)).toEqual(['consume', 'provide', 'consume'])
    expect(child.mock.calls.map(([e]) => e.writable)).toEqual([true, false, false])
    dispose()
  })
})
