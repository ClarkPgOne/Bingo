import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount } from 'bingox'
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
