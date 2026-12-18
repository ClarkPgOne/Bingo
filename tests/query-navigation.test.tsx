import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount } from 'bingox'
import { queryParam } from 'bingox/forms'
import { createRouter, type Router } from '@bingox/router'

const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  vi.useRealTimers()
  history.replaceState(null, '', '/')
})
function type(input: HTMLInputElement, text: string) {
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
for (const mode of ['history', 'hash'] as const) {
  const prefix = mode === 'hash' ? '/base#/' : '/'
  it(
    'drops a delayed edit on ' + mode + ' navigation even when the next query has the same value',
    () => {
      vi.useFakeTimers()
      history.replaceState({ app: 1 }, '', prefix + 'a?q=kept')
      const host = document.createElement('main')
      let router!: Router
      function App() {
        router = createRouter({ '/a': () => null, '/b': () => null }, { mode })
        let term = queryParam('q', '', { mode })
        let other = queryParam('page', 1, { mode })
        return (
          <div>
            <input bind:value={term} debounce={200} />
            <button onClick={() => other++}>Page</button>
          </div>
        )
      }
      stops.push(mount(App, host))
      const input = host.querySelector('input')!
      type(input, 'stale')
      router.navigate('/b?q=kept', true)
      input.dispatchEvent(new Event('blur'))
      vi.advanceTimersByTime(210)
      flushSync()
      expect(router.url).toBe('/b?q=kept')
      expect(input.value).toBe('kept')
      type(input, 'current')
      host.querySelector('button')!.click()
      flushSync()
      vi.advanceTimersByTime(210)
      flushSync()
      expect(router.url).toBe('/b?q=current&page=2')
      expect(history.state).toEqual({ app: 1 })
      type(input, 'traversal')
      history.replaceState({ app: 1 }, '', prefix + 'b?q=current&page=3')
      window.dispatchEvent(new PopStateEvent('popstate'))
      if (mode === 'hash') window.dispatchEvent(new Event('hashchange'))
      vi.advanceTimersByTime(210)
      flushSync()
      expect(router.url).toBe('/b?q=current&page=3')
      expect(input.value).toBe('current')
    },
  )
  it(
    'restores a rejected delayed ' +
      mode +
      ' query and ignores a late rejection after another edit',
    async () => {
      vi.useFakeTimers()
      history.replaceState({ app: 1 }, '', prefix + 'a?q=old')
      const host = document.createElement('main')
      let router!: Router, deny!: (decision: false) => void
      function Page() {
        let query = queryParam('q', '', { mode })
        return <input bind:value={query} debounce={40} />
      }
      stops.push(
        mount(() => {
          router = createRouter(
            { '/a': Page },
            {
              mode,
              beforeEach: ({ query }) => {
                if (query.get('q') === 'wait')
                  return new Promise<false>((done) => {
                    deny = done
                  })
                if (query.get('q') === 'refuse') return Promise.resolve(false)
                return query.get('q') !== 'blocked'
              },
            },
          )
          return <router.View />
        }, host),
      )
      const input = host.querySelector('input')!
      function edit(text: string) {
        type(input, text)
        vi.advanceTimersByTime(40)
        flushSync()
      }
      for (const bad of ['blocked', 'refuse']) {
        edit(bad)
        expect(await router.ready).toBe(false)
        flushSync()
        expect(router.url).toBe('/a?q=old')
        expect(input.value).toBe('old')
      }
      edit('wait')
      const first = router.ready
      edit('accepted')
      deny(false)
      expect(await first).toBe(false)
      expect(await router.ready).toBe(true)
      flushSync()
      expect(router.url).toBe('/a?q=accepted')
      expect(host.querySelector('input')).toBe(input)
      expect(input.value).toBe('accepted')
    },
  )
}

it.each(['history', 'hash'] as const)(
  'only adds approved %s searches to browser history',
  async (mode) => {
    const url = mode === 'hash' ? '/site?keep=yes#/list?q=one' : '/list?q=one#top'
    history.replaceState({ app: 5 }, '', url)
    const length = history.length
    const host = document.createElement('div')
    let router!: Router
    let set!: (value: string) => void
    stops.push(
      mount(() => {
        router = createRouter(
          { '/list': () => null },
          {
            mode,
            beforeEach: (to) => {
              if (to.query.get('q') === 'no') return Promise.resolve(false)
              if (to.query.get('q') === 'old') return new Promise<boolean>(() => {})
              return true
            },
          },
        )
        const q = queryParam.cell<string>('q', '', { mode, push: true })
        set = (value) => (q.value = value)
        return <span>{q.value}</span>
      }, host),
    )
    set('no')
    expect(await router.ready).toBe(false)
    expect(history.length).toBe(length)
    expect(location.href.endsWith(url)).toBe(true)
    set('old')
    const stale = router.ready
    set('fresh')
    expect(await stale).toBe(false)
    expect(await router.ready).toBe(true)
    expect(history.length).toBe(length + 1)
    expect(location.href.endsWith(url.replace('one', 'fresh'))).toBe(true)
    expect(history.state).toEqual({ app: 5 })
    flushSync()
    expect(host.textContent).toBe('fresh')
  },
)
