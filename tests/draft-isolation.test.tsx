import { afterEach, expect, it, vi } from 'vitest'
import { createRoot, flushSync, mount, signal } from 'bingox'
import { Remember, remember } from 'bingox/memory'
import { compile } from '@bingox/compiler'

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  localStorage.clear()
  sessionStorage.clear()
})

it.each(['memory', 'session', 'local'] as const)(
  'isolates account, record, version and child scope in %s',
  (storage) => {
    function Line() {
      let units = remember(1, { key: 'units' })
      let name = 'new'
      return (
        <button
          onClick={() => {
            units++
            name = 'changed'
          }}
        >
          {name}/{units}
        </button>
      )
    }
    function Page() {
      let account = 'a/b'
      let id = 'c'
      let version = 1
      return (
        <section>
          <button onClick={() => (account = account === 'a/b' ? 'a' : 'a/b')}>Account</button>
          <button onClick={() => (id = id === 'c' ? 'b/c' : 'c')}>Record</button>
          <button onClick={() => (version = 3 - version)}>Version</button>
          <Remember account={account} id={id} version={version} storage={storage}>
            <Remember id="line" include={['name']}>
              <Line />
            </Remember>
          </Remember>
        </section>
      )
    }
    const host = document.createElement('div')
    const stop = mount(Page, host)
    const edit = () => host.querySelectorAll('button')[3]
    const change = (index: number, expected: string) => {
      host.querySelectorAll('button')[index].click()
      flushSync()
      expect(edit().textContent).toBe(expected)
    }
    edit().click()
    change(0, 'new/1')
    change(1, 'new/1')
    edit().click()
    edit().click()
    change(2, 'new/1')
    change(2, 'changed/3')
    change(1, 'new/1')
    change(0, 'changed/2')
    change(2, 'new/1')
    change(2, 'changed/2')
    stop()
  },
)

it('scopes explicit keys independently and keeps a failed persistent update in this tab', () => {
  function Item(props: { account: string; version: number }) {
    let quantity = remember(0, {
      key: 'private-units',
      account: props.account,
      version: props.version,
      storage: 'session',
    })
    return <button onClick={() => quantity++}>{quantity}</button>
  }
  const host = document.createElement('div')
  function check(account: string, version: number, expected: string, edit = false) {
    const stop = mount(() => <Item account={account} version={version} />, host)
    expect(host.textContent).toBe(expected)
    if (edit) host.querySelector('button')!.click()
    stop()
  }
  check('one', 1, '0', true)
  const fail = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError')
  })
  check('one', 1, '1', true)
  check('two', 1, '0')
  check('one', 2, '0')
  fail.mockRestore()
  check('one', 1, '2', true)
  check('one', 1, '3')
})

it('expires an in-memory draft when persistent access is completely blocked', () => {
  vi.useFakeTimers()
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError')
  })
  function Page() {
    let value = remember(0, { key: 'blocked', storage: 'local', ttl: '2s' })
    return <button onClick={() => value++}>{value}</button>
  }
  const host = document.createElement('div')
  const stop = mount(Page, host)
  host.querySelector('button')!.click()
  stop()
  const again = mount(Page, host)
  expect(host.textContent).toBe('1')
  again()
  vi.advanceTimersByTime(2000)
  const expired = mount(Page, host)
  expect(host.textContent).toBe('0')
  expired()
})

it('ignores unrelated scroll events and lets a real scroll cancel the pending restoration', () => {
  vi.useFakeTimers()
  const host = document.createElement('div')
  document.body.append(host)
  const view = () => (
    <Remember id="pane" scroll="#pane">
      <div id="pane">
        <section />
      </div>
    </Remember>
  )
  const current = () => host.querySelector<HTMLElement>('#pane')!
  function move(y: number) {
    current().scrollTop = y
    current().dispatchEvent(new Event('scroll'))
  }
  const stop = mount(view, host)
  move(150)
  current().scrollTop = 0
  host.querySelector('section')!.dispatchEvent(new Event('scroll'))
  stop()
  const scroll = vi.fn()
  const again = mount(view, host)
  current().scrollTo = scroll
  vi.advanceTimersByTime(32)
  expect(scroll).toHaveBeenCalledWith(0, 150)
  again()
  const final = mount(view, host)
  current().scrollTo = scroll
  move(90)
  vi.advanceTimersByTime(32)
  expect(scroll).toHaveBeenCalledTimes(1)
  final()
  host.remove()
})

it('excludes constant password aliases from automatic drafts and rejects explicit persistence', () => {
  const source =
    "const type='PASSWORD'; const fieldType = type; export default function Login(){let secret='';return <input type={fieldType} bind:value={secret}/>}"
  const code = compile(source, { debug: true, hot: true }).code
  expect(code).not.toContain('Login:secret')
  expect(code).not.toContain('restore(')
  for (const [sourceModule, method, args] of [
    ['forms', 'queryParam', "'q',''"],
    ['memory', 'remember', "''"],
  ]) {
    expect(() =>
      compile(
        'import {' +
          method +
          "} from 'bingox/" +
          sourceModule +
          "';" +
          source.replace("secret=''", 'secret=' + method + '(' + args + ')'),
      ),
    ).toThrow(/password/i)
  }
})

it.each(['replace', 'clear', 'expire'] as const)(
  'respects a later storage change after a failed write (%s)',
  (operation) => {
    vi.useFakeTimers()
    function Editor() {
      let value = remember(0, { key: 'after-quota-' + operation, storage: 'local', ttl: '2s' })
      return <button onClick={() => value++}>{value}</button>
    }
    function open(edit = false) {
      const host = document.createElement('div')
      const stop = mount(Editor, host)
      const restored = host.textContent
      if (edit) host.querySelector('button')!.click()
      stop()
      return restored
    }
    expect(open(true)).toBe('0')
    const key = localStorage.key(0)!
    const fail = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError')
    })
    expect(open(true)).toBe('1')
    fail.mockRestore()
    expect(open()).toBe('2')
    if (operation === 'expire') vi.advanceTimersByTime(2000)
    // Another same-origin document can now replace or clear the persisted value.
    const replacement = JSON.stringify({ data: '3', expires: Date.now() + 2000 })
    if (operation === 'clear') localStorage.clear()
    else localStorage.setItem(key, replacement)
    expect(open()).toBe(operation === 'clear' ? '0' : '3')
    expect(localStorage.getItem(key)).toBe(operation === 'clear' ? null : replacement)
  },
)

it('keeps nested account scope keys compact and separates each level', () => {
  function Field() {
    let value = remember(0, { key: 'depth' })
    return <button onClick={() => value++}>{value}</button>
  }
  function Level(props: { depth: number; name: string }) {
    return (
      <Remember id={'part-' + props.depth} account={props.name} version="v1" storage="session">
        {props.depth ? <Level depth={props.depth - 1} name="nested" /> : <Field />}
      </Remember>
    )
  }
  const host = document.createElement('div')
  const stop = mount(() => <Level depth={5} name="outer" />, host)
  host.querySelector('button')!.click()
  stop()
  expect(sessionStorage.key(0)!.length).toBeLessThan(1024)
  const other = mount(() => <Level depth={5} name="other" />, host)
  expect(host.textContent).toBe('0')
  other()
  const again = mount(() => <Level depth={5} name="outer" />, host)
  expect(host.textContent).toBe('1')
  again()
})

it('does not reserve a draft slot when setup is missing a cleanup owner', () => {
  const cell = () => remember.cell(signal(0), 'ownerless-draft', { storage: 'session' })
  createRoot((stop) => {
    cell().value = 2
    stop()
  })
  expect(cell).toThrow(/onCleanup/)
  createRoot((stop) => {
    expect(cell().value).toBe(2)
    stop()
  })
})

it('retains a failed save if the backing store cannot be read', () => {
  const edit = () => remember.cell(signal(0), 'unreadable', { storage: 'session' })
  const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError')
  })
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError')
  })
  createRoot((stop) => {
    edit().value = 3
    stop()
  })
  createRoot((stop) => {
    expect(edit().value).toBe(3)
    stop()
  })
  read.mockRestore()
  write.mockRestore()
  createRoot((stop) => {
    const value = edit()
    expect(value.value).toBe(3)
    value.value = 4
    stop()
  })
  const key = sessionStorage.key(0)!
  expect(JSON.parse(sessionStorage.getItem(key)!).data).toBe('4')
})

it('isolates generated draft names across modules without embedding absolute checkout paths', () => {
  const source = `import {remember} from 'bingox/memory'
  function Edit(){
    let text = ''
    let rate = remember(1)
    return <input bind:value={text} data-rate={rate} />
  }`
  const readKeys = (root: string, feature: string) => {
    const filename = root + '/src/' + feature + '/panels/common/Edit.tsx'
    const { code } = compile(source, { filename })
    expect(code).not.toContain(root)
    const keys = [...code.matchAll(/"([^"]*Edit:(?:rate|text))"/g)].map((hit) => hit[1])
    expect(keys).toHaveLength(2)
    return keys
  }
  const a = readKeys('/build/first', 'sales')
  const b = readKeys('/build/first', 'purchasing')
  expect(a[0]).not.toBe(b[0])
  expect(a[1]).not.toBe(b[1])
  expect(readKeys('/some/other/checkout', 'sales')).toEqual(a)
})

it('never removes a later persistent draft when an unreadable fallback expires', () => {
  vi.useFakeTimers()
  const edit = () => remember.cell(signal(0), 'unknown-baseline', { storage: 'local', ttl: '2s' })
  const read = vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError')
  })
  const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError')
  })
  createRoot((stop) => {
    edit().value = 2
    stop()
  })
  const key = write.mock.calls[0][0]
  read.mockRestore()
  write.mockRestore()
  vi.advanceTimersByTime(2000)
  const newer = JSON.stringify({ data: '3', expires: Date.now() + 2000 })
  localStorage.setItem(key, newer)
  createRoot((stop) => {
    const restored = edit().value
    stop()
    expect(restored).toBe(3)
  })
  expect(localStorage.getItem(key)).toBe(newer)
})
