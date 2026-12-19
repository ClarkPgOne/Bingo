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

for (const mode of ['history', 'hash'] as const) {
  for (const push of [true, false]) {
    it('rolls back an unapproved ' + mode + ' query on disposal, push=' + push, async () => {
      const path = mode === 'history' ? '/draft?tab=order#details' : '/view?host=1#/draft?tab=order'
      history.replaceState({ page: 3 }, '', path)
      const length = history.length
      let guard!: AbortSignal
      let router!: Router
      let edit!: () => void
      const stop = mount(() => {
        router = createRouter(
          { '/draft': () => null },
          {
            mode,
            beforeEach: ({ query }, _, signal) => {
              if (!query.has('search')) return true
              guard = signal
              return new Promise<boolean>(() => {})
            },
          },
        )
        const term = queryParam.cell<string>('search', '', { mode, push })
        edit = () => {
          term.value = 'pending'
        }
        return null
      }, document.createElement('main'))
      edit()
      expect(router.pending).toBe(true)
      const pending = router.ready
      stop()
      expect(guard.aborted).toBe(true)
      await expect(pending).resolves.toBe(false)
      expect(location.href.endsWith(path)).toBe(true)
      expect(history.state).toEqual({ page: 3 })
      expect(history.length).toBe(length)
    })
  }
  it('keeps newer host navigation when disposing a pending ' + mode + ' edit', () => {
    history.replaceState(null, '', mode === 'history' ? '/draft' : '/#/draft')
    let edit!: () => void
    const stop = mount(() => {
      createRouter(
        { '/draft': () => null },
        {
          mode,
          beforeEach: ({ query }) => (query.has('q') ? new Promise<boolean>(() => {}) : true),
        },
      )
      const q = queryParam.cell<string>('q', '', { mode, push: true })
      edit = () => {
        q.value = 'late'
      }
      return null
    }, document.createElement('main'))
    edit()
    const newer = mode === 'history' ? '/host?keep=yes#section' : '/host#/new'
    history.replaceState({ host: true }, '', newer)
    stop()
    expect(location.href.endsWith(newer)).toBe(true)
    expect(history.state).toEqual({ host: true })
  })
}

it('keeps a host fragment when navigation interrupts a guarded history edit', async () => {
  const path = '/settings?tab=open#top'
  history.replaceState({ section: 2 }, '', path)
  let router!: Router, edit!: () => void
  stops.push(
    mount(() => {
      router = createRouter(
        { '/settings': () => null },
        {
          mode: 'history',
          beforeEach: (to) => {
            if (to.query.has('q')) return new Promise<boolean>(() => {})
            return to.path !== '/locked'
          },
        },
      )
      const q = queryParam.cell<string>('q', '', { push: true })
      edit = () => {
        q.value = 'later'
      }
      return null
    }, document.createElement('main')),
  )
  edit()
  expect(await router.navigate('/locked')).toBe(false)
  expect(location.href.endsWith(path)).toBe(true)
  expect(history.state).toEqual({ section: 2 })
})

it.each([true, false])(
  'settles pending disposal with restricted history, legacy=%s',
  async (legacy) => {
    history.replaceState(null, '', '/draft')
    let guard!: AbortSignal
    let router!: Router
    let edit!: () => void
    const stop = mount(() => {
      router = createRouter(
        { '/draft': () => null },
        {
          mode: 'history',
          beforeEach: ({ query }, _, signal) => {
            if (!query.has('q')) return true
            guard = signal
            return new Promise<boolean>(() => {})
          },
        },
      )
      const term = queryParam.cell('q', '', { mode: 'history' })
      edit = () => {
        term.value = 'pending'
      }
      return null
    }, document.createElement('main'))
    if (legacy) {
      // An older control writes the location before notifying the router.
      history.replaceState(null, '', '/draft?q=pending')
      window.dispatchEvent(new CustomEvent('bingox:query', { detail: 'history' }))
    } else edit()
    const pending = router.ready
    const blocked = vi.spyOn(history, 'replaceState').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError')
    })
    try {
      if (legacy) {
        expect(stop).toThrow()
        expect(blocked).toHaveBeenCalledOnce()
      } else {
        expect(stop).not.toThrow()
        expect(blocked).not.toHaveBeenCalled()
      }
    } finally {
      blocked.mockRestore()
    }
    expect(guard.aborted).toBe(true)
    expect(router.pending).toBe(false)
    await expect(pending).resolves.toBe(false)
  },
)

for (const mode of ['hash', 'history'] as const) {
  it.each([true, false])(
    'keeps the accepted ' + mode + ' entry during a query guard, push=%s',
    async (push) => {
      const original =
        mode === 'hash' ? '/shop?keep=1#/list?q=accepted' : '/list?q=accepted#section'
      history.replaceState({ host: 7 }, '', original)
      let router!: Router, decide!: (ok: boolean) => void, change!: (text: string) => void
      const host = document.createElement('div')
      stops.push(
        mount(() => {
          router = createRouter(
            { '/list': () => null },
            {
              mode,
              beforeEach: (to) =>
                to.query.get('q') === 'accepted' ||
                new Promise<boolean>((r) => {
                  decide = r
                }),
            },
          )
          const q = queryParam.cell('q', '', { mode, push })
          change = (v) => {
            q.value = v
          }
          return <input bind:value={q.value} />
        }, host),
      )
      change('draft')
      const first = router.ready
      expect(router.pending).toBe(true)
      expect(location.href.endsWith(original)).toBe(true)
      expect(history.state).toEqual({ host: 7 })
      flushSync()
      expect(host.querySelector('input')!.value).toBe('draft')
      change('new')
      expect(await first).toBe(false)
      expect(location.href.endsWith(original)).toBe(true)
      decide(true)
      expect(await router.ready).toBe(true)
      expect(location.href.endsWith(original.replace('accepted', 'new'))).toBe(true)
      expect(history.state).toEqual({ host: 7 })
    },
  )
  it('does not replace a pending ' + mode + ' traversal with an old field edit', async () => {
    const prefix = mode === 'hash' ? '/shell?keep=1#' : ''
    history.replaceState({ host: 1 }, '', prefix + '/list?q=accepted')
    let router!: Router, decide!: (ok: boolean) => void, change!: () => void
    stops.push(
      mount(() => {
        router = createRouter(
          { '/list': () => null, '/away': () => null },
          {
            mode,
            beforeEach: (_to, from) =>
              !from ||
              new Promise<boolean>((r) => {
                decide = r
              }),
          },
        )
        const q = queryParam.cell('q', '', { mode })
        change = () => {
          q.value = 'unapproved'
        }
        return null
      }, document.createElement('div')),
    )
    const url = prefix + '/away?q=back'
    history.pushState({ host: 2 }, '', url)
    window.dispatchEvent(new Event(mode === 'hash' ? 'hashchange' : 'popstate'))
    const arrival = router.ready
    change()
    expect(location.href.endsWith(url)).toBe(true)
    expect(history.state).toEqual({ host: 2 })
    decide(true)
    expect(await arrival).toBe(true)
    expect(router.url).toBe('/away?q=back')
  })
}

function pendingSearch(mode: 'hash' | 'history', push = false, base = '/') {
  const decisions: ((decision: boolean) => void)[] = []
  let router!: Router
  const host = document.createElement('div')
  stops.push(
    mount(() => {
      // Models may register their listeners before or after the router.
      const q = queryParam.cell('q', '', { mode, push })
      router = createRouter(
        { '/': () => null, '/list': () => null, '/next': () => null },
        {
          mode,
          base,
          beforeEach: (to) =>
            !to.query.has('q') || new Promise<boolean>((resolve) => decisions.push(resolve)),
        },
      )
      return <input bind:value={q.value} />
    }, host),
  )
  const input = host.querySelector('input')!
  return {
    router,
    decisions,
    input,
    edit(text: string) {
      type(input, text)
      flushSync()
    },
  }
}

function hashChanged() {
  return new Promise<void>((resolve) =>
    window.addEventListener('hashchange', () => resolve(), { once: true }),
  )
}

it('keeps a newer hash draft through a queued fragment event and respects clearing it', async () => {
  history.replaceState(null, '', '/#/list')
  const { router, decisions, input, edit } = pendingSearch('hash')
  const tick = hashChanged()
  router.navigate('/next')
  edit('first')
  const pending = router.ready
  await tick
  flushSync()
  expect(router.pending).toBe(true)
  expect(input.value).toBe('first')
  edit('')
  decisions[0](true)
  expect(await pending).toBe(false)
  await router.ready
  flushSync()
  expect([router.url, location.hash, input.value]).toEqual(['/next', '#/next', ''])
})

it('drops a stale field edit between a browser hash write and hashchange', async () => {
  history.replaceState(null, '', '/#/list')
  const { router, decisions, input, edit } = pendingSearch('hash')
  const tick = hashChanged()
  location.hash = '/next'
  edit('draft')
  const immediate = location.hash
  await tick
  decisions[0]?.(false)
  await router.ready
  flushSync()
  expect([immediate, location.hash, router.url, input.value]).toEqual([
    '#/next',
    '#/next',
    '/next',
    '',
  ])
})

for (const mode of ['hash', 'history'] as const) {
  it.each([true, false])(
    'cancels a pending ' + mode + ' edit across identical entries, push=%s',
    async (push) => {
      const url = mode === 'hash' ? '/host#/list' : '/list#host'
      history.replaceState({ id: 1 }, '', url)
      const { router, decisions, input, edit } = pendingSearch(mode, push)
      edit('draft')
      const previous = router.ready
      history.replaceState({ id: 2 }, '', url)
      window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }))
      decisions[0](true)
      expect(await previous).toBe(false)
      flushSync()
      expect([router.url, router.pending, input.value]).toEqual(['/list', false, ''])
      expect(history.state).toEqual({ id: 2 })
      expect(location.href.endsWith(url)).toBe(true)
    },
  )
}
it('keeps the exact host base on query rejection even when history is read-only', async () => {
  history.replaceState({ id: 1 }, '', '/shop#top')
  const { router, decisions, input, edit } = pendingSearch('history', false, '/shop')
  const blocked = vi.spyOn(history, 'replaceState').mockImplementation(() => {
    throw new DOMException('blocked', 'SecurityError')
  })
  try {
    edit('draft')
    decisions[0](false)
    await expect(router.ready).resolves.toBe(false)
    flushSync()
    expect([router.url, input.value]).toEqual(['/', ''])
    expect(location.href.endsWith('/shop#top')).toBe(true)
    expect(history.state).toEqual({ id: 1 })
    expect(blocked).not.toHaveBeenCalled()
    // A necessary write may still fail. The control must reflect the address.
    edit('new')
    decisions[1](true)
    await expect(router.ready).rejects.toThrow('blocked')
    flushSync()
    expect([router.url, input.value]).toEqual(['/', ''])
    expect(blocked).toHaveBeenCalledOnce()
  } finally {
    blocked.mockRestore()
  }
})
