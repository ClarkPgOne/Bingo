import { afterEach, expect, it, vi } from 'vitest'
import { createRoot, effect, flushSync } from '@bingo/core'
import { createRouter, matchRoute, type RouterOptions, type Routes } from '@bingo/router'

const routes: Routes = {
  '/': () => 'Home',
  '/item/:id': ({ params, query }) => params.id + '/' + query.getAll('tag').join(','),
  '/item/new': () => 'Create',
  '/login': () => 'Login',
  '*': () => 'Missing',
}

const cleanups: (() => void)[] = []
function setup(options?: RouterOptions) {
  return createRoot((dispose) => {
    cleanups.push(dispose)
    const router = createRouter(routes, options)
    const view = router.View()
    const rendered: unknown[] = []
    effect(() => {
      rendered.push(view())
    })
    return { router, rendered, dispose }
  })
}

afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose()
  history.replaceState(null, '', '/')
})

it('matches server paths without a browser and isolates each request', () => {
  vi.stubGlobal('window', undefined)
  vi.stubGlobal('location', undefined)
  try {
    const a = matchRoute(routes, '/item/blue%2Fgrey?tag=one?two&tag=3')
    expect(a.params.id).toBe('blue/grey')
    expect(a.path).toBe('/item/blue%2Fgrey')
    expect(a.query.getAll('tag')).toEqual(['one?two', '3'])
    expect(a.pattern).toBe('/item/:id')
    a.query.delete('tag')
    expect(matchRoute(routes, a.url).query.size).toBe(2)
    expect(matchRoute(routes, '/item/new').page).toBe(routes['/item/new'])
    expect(matchRoute(routes, '/item/%ZZ').pattern).toBe('*')
    expect(matchRoute({}, '/unknown')).toMatchObject({ page: undefined, pattern: null })
  } finally {
    vi.unstubAllGlobals()
  }
})

it('preserves hash links, redirects on initial load and removes the hash listener', () => {
  history.replaceState({ data: 1 }, '', '/static.html#/private')
  const { router, rendered, dispose } = setup({
    beforeEach: ({ path }) => (path === '/private' ? '/login' : true),
  })
  expect(rendered).toEqual(['Login'])
  expect(router.href('/item/red chair?tag=test')).toBe('#/item/red%20chair?tag=test')
  expect(location.hash).toBe('#/login')
  expect(history.state).toEqual({ data: 1 })
  history.replaceState(null, '', '#/item/new')
  window.dispatchEvent(new HashChangeEvent('hashchange'))
  flushSync()
  expect(rendered).toEqual(['Login', 'Create'])
  dispose()
  history.replaceState(null, '', '#/login')
  window.dispatchEvent(new HashChangeEvent('hashchange'))
  expect(router.path).toBe('/item/new')
})

it('handles deep links, query changes, replacement and actual back/forward traversal', async () => {
  history.replaceState({ original: true }, '', '/shop/item/a?tag=one')
  const { router, rendered, dispose } = setup({ mode: 'history', base: '/shop/' })
  expect(rendered).toEqual(['a/one'])
  expect(router.path).toBe('/item/a')
  expect(router.url).toBe('/item/a?tag=one')
  expect(router.href('/item/new')).toBe('/shop/item/new')
  const length = history.length
  router.navigate('/item/a?tag=two&tag=three', true)
  flushSync()
  expect(history.state).toEqual({ original: true })
  expect(history.length).toBe(length)
  expect(location.search).toBe('?tag=two&tag=three')
  router.navigate('/item/new')
  flushSync()
  expect(location.pathname).toBe('/shop/item/new')
  expect(history.length).toBe(length + 1)
  const move = async (step: number) => {
    const changed = new Promise<void>((done) => {
      window.addEventListener('popstate', () => done(), { once: true })
    })
    history.go(step)
    await changed
    flushSync()
  }
  await move(-1)
  expect(router.path).toBe('/item/a')
  await move(1)
  expect(rendered).toEqual(['a/one', 'a/two,three', 'Create', 'a/two,three', 'Create'])
  dispose()
  history.replaceState(null, '', '/shop/')
  window.dispatchEvent(new PopStateEvent('popstate'))
  expect(router.path).toBe('/item/new')
})

it('confines navigation to the application base and yields to unrelated history entries', () => {
  history.replaceState(null, '', '/shopper')
  const { router, rendered } = setup({ mode: 'history', base: '/shop' })
  expect(router.url).toBeNull()
  expect(rendered).toEqual([null])
  expect(router.href('/%2e%2e/path')).toBe('/shop/path')
  for (const bad of [
    'https://other.invalid/',
    '//other',
    '/a/..//other',
    '/\\other',
    'relative',
    '/a#b',
  ]) {
    expect(() => router.navigate(bad)).toThrow(/Bingo router/)
  }
  expect(location.pathname).toBe('/shopper')
  router.navigate('/', true)
  flushSync()
  history.replaceState(null, '', '/shop')
  window.dispatchEvent(new PopStateEvent('popstate'))
  expect(router.path).toBe('/')
  history.replaceState(null, '', '/other')
  window.dispatchEvent(new PopStateEvent('popstate'))
  flushSync()
  expect(rendered).toEqual([null, 'Home', null])
  expect(() => setup({ base: '/wrong' })).toThrow(/base/)
  expect(() => setup({ mode: 'history', base: '/shop?q=1' })).toThrow(/base/)
})

it('runs chained guards before writing and restores a cancelled history transition', () => {
  const calls: Array<[string, string | undefined]> = []
  const { router, rendered } = setup({
    mode: 'history',
    beforeEach(to, from) {
      calls.push([to.url, from?.url])
      if (to.path === '/locked') return false
      if (to.path === '/item/new') return '/private'
      if (to.path === '/private') return '/login'
    },
  })
  const push = vi.spyOn(history, 'pushState')
  expect(router.navigate('/locked')).toBe(false)
  expect(router.navigate('/item/new')).toBe(true)
  flushSync()
  expect(calls).toEqual([
    ['/', undefined],
    ['/locked', '/'],
    ['/item/new', '/'],
    ['/private', '/'],
    ['/login', '/'],
  ])
  expect(push).toHaveBeenCalledOnce()
  expect(rendered).toEqual(['Home', 'Login'])
  history.replaceState(null, '', '/locked')
  window.dispatchEvent(new PopStateEvent('popstate'))
  flushSync()
  expect(location.pathname).toBe('/login')
  expect(router.path).toBe('/login')
  expect(rendered).toEqual(['Home', 'Login'])
})

it('fails closed on the initial route and rejects loops, nested navigation and asynchronous guards', () => {
  const { router, rendered } = setup({
    beforeEach(to) {
      if (to.path === '/') return false
      if (to.path === '/a') return '/b'
      if (to.path === '/b') return '/a'
      if (to.path === '/growing') return to.url + '?'
      if (to.path === '/reenter') router.navigate('/login')
      if (to.path === '/async') return Promise.resolve(false) as unknown as boolean
    },
  })
  expect(rendered).toEqual([null])
  expect(router.url).toBeNull()
  expect(() => router.navigate('/a')).toThrow(/redirect loop/)
  expect(() => router.navigate('/growing?start')).toThrow(/redirect loop/)
  expect(() => router.navigate('/reenter')).toThrow(/return a redirect/)
  expect(() => router.navigate('/async')).toThrow(/synchronous/)
  expect(location.hash).toBe('')
  expect(router.navigate('/login', true)).toBe(true)
  flushSync()
  expect(rendered).toEqual([null, 'Login'])
})
