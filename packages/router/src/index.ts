import { component, onCleanup, signal, untrack, type Component } from '@bingo/core'

export type RouteProps = { params: Record<string, string>; query: URLSearchParams }
export type Routes = Record<string, Component<RouteProps>>
export interface RouteMatch extends RouteProps {
  url: string
  path: string
  pattern: string | null
  page: Component<RouteProps> | undefined
}

export interface RouterOptions {
  mode?: 'hash' | 'history'
  /** History mode only. Application URLs passed to navigate and matchRoute omit this prefix. */
  base?: string
  /** Return a local URL to redirect, false to cancel, or true/undefined to continue. */
  beforeEach?: (to: RouteMatch, from: RouteMatch | null) => boolean | string | void
}

// Resolve dot segments before adding the deployment prefix. Avoid hrefs that can
// turn into network-path references, including after URL normalization.
function localURL(url: string) {
  if (!url.startsWith('/') || url.startsWith('//') || /[\\#\t\r\n]/.test(url)) {
    throw new Error('Bingo router: expected a path starting with / and no origin or fragment')
  }
  const { pathname, search } = new URL(url, 'https://bingo.invalid')
  if (pathname.startsWith('//')) throw new Error('Bingo router: invalid path')
  return pathname + search
}

function resolve(routes: Routes, url: string): RouteMatch {
  const [path, ...search] = url.split('?')
  const query = new URLSearchParams(search.join('?'))
  const result = (pattern: string | null, params: Record<string, string> = {}): RouteMatch => ({
    url,
    path,
    pattern,
    params,
    query,
    page: pattern === null ? undefined : routes[pattern],
  })
  if (Object.hasOwn(routes, path)) return result(path)
  const segments = path.split('/')
  for (const pattern of Object.keys(routes)) {
    const parts = pattern.split('/')
    if (segments.length !== parts.length || !pattern.includes(':')) continue
    const params: Record<string, string> = Object.create(null)
    const fits = parts.every((part, i) => {
      if (!part.startsWith(':')) return part === segments[i]
      if (!segments[i]) return false
      try {
        params[part.slice(1)] = decodeURIComponent(segments[i])
      } catch {
        return false
      }
      return true
    })
    if (fits) return result(pattern, params)
  }
  return result(Object.hasOwn(routes, '*') ? '*' : null)
}

/** Match an application path on the server or in a browser without setting up a listener. */
export function matchRoute(routes: Routes, url: string): RouteMatch {
  return resolve(routes, localURL(url))
}

/** Create inside a component or root. Navigation guards run synchronously before rendering. */
export function createRouter(routes: Routes, options: RouterOptions = {}) {
  const { mode = 'hash', base = '/', beforeEach } = options
  if (mode !== 'hash' && mode !== 'history') throw new Error('Bingo router: unknown mode')
  if (base.includes('?') || (mode === 'hash' && base !== '/')) {
    throw new Error('Bingo router: base requires a history path without a query')
  }
  const prefix = localURL(base).replace(/\/+$/, '')
  const event = mode === 'hash' ? 'hashchange' : 'popstate'
  const current = signal<string | null>(null)
  let navigating = false

  function read() {
    let path: string
    if (mode === 'hash') {
      path = location.hash.slice(1) || '/'
    } else {
      const { pathname, search } = location
      if (pathname !== prefix && !pathname.startsWith(prefix + '/')) return null
      path = (pathname.slice(prefix.length) || '/') + search
    }
    // An unrelated anchor or an out-of-base URL belongs to the host.
    try {
      return localURL(path)
    } catch {
      return null
    }
  }

  const link = (url: string) => (mode === 'hash' ? '#' : prefix) + url
  function write(url: string, replace: boolean) {
    if (replace) history.replaceState(history.state, '', link(url))
    else if (mode === 'hash') location.hash = url
    else history.pushState(null, '', link(url))
  }

  function guard(url: string, previous: string | null) {
    if (!beforeEach) return url
    const seen = new Set<string>()
    const from = previous === null ? null : resolve(routes, previous)
    while (true) {
      if (seen.has(url) || seen.size >= 16) throw new Error('Bingo router: redirect loop')
      seen.add(url)
      const action = beforeEach(resolve(routes, url), from)
      if (action === false) return null
      if (action === undefined || action === true) return url
      if (typeof action !== 'string') throw new Error('Bingo router: expected a synchronous guard')
      url = localURL(action)
    }
  }

  function transition(request: string | null, replace: boolean, external: boolean) {
    if (navigating) throw new Error('Bingo router: return a redirect instead of calling navigate')
    if (request === null) {
      current.value = null
      return false
    }
    const previous = untrack(() => current.value)
    if (external && previous === request) return true
    navigating = true
    try {
      const destination = untrack(() => guard(request, previous))
      if (destination === null) {
        if (external && previous !== null) write(previous, true)
        return false
      }
      if (external ? destination !== request : destination !== previous || replace) {
        write(destination, replace)
      }
      current.value = destination
      return true
    } catch (error) {
      if (external && previous !== null) write(previous, true)
      throw error
    } finally {
      navigating = false
    }
  }

  const sync = () => transition(read(), true, true)
  onCleanup(() => window.removeEventListener(event, sync))
  sync()
  window.addEventListener(event, sync)
  return {
    get path() {
      return current.value?.split('?')[0] ?? ''
    },
    get url() {
      return current.value
    },
    href: (url: string) => link(localURL(url)),
    navigate: (url: string, replace = false) => transition(localURL(url), replace, false),
    View: () => () => {
      const url = current.value
      if (url === null) return null
      const { page, params, query } = resolve(routes, url)
      return page ? component(page, { params, query }) : null
    },
  }
}
