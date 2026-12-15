import { component, onCleanup, signal, untrack, type Child, type Signal } from '@bingo/core'
import {
  createMatcher,
  localURL,
  type MatchedLayout,
  type RouteTree,
  type RouteMatch,
} from './match.js'
export {
  matchRoute,
  type LayoutProps,
  type MatchedLayout,
  type RouteProps,
  type Routes,
  type RouteTree,
  type RouteMatch,
} from './match.js'

export type GuardDecision = boolean | string | void
type GuardResult = GuardDecision | PromiseLike<GuardDecision>
export interface RouterOptions<Decision extends GuardResult = GuardResult> {
  mode?: 'hash' | 'history'
  /** History mode only. Application URLs passed to navigate and matchRoute omit this prefix. */
  base?: string
  /** Return a local URL to redirect, false to cancel, or true/undefined to continue. */
  beforeEach?: (to: RouteMatch, from: RouteMatch | null, signal: AbortSignal) => Decision
}

type Navigation = boolean | Promise<boolean>
export interface Router<Result extends Navigation = Navigation> {
  readonly path: string
  readonly url: string | null
  readonly pending: boolean
  readonly error: unknown
  /** Completion of the latest navigation, including browser-initiated transitions. */
  readonly ready: Promise<boolean>
  href(url: string): string
  navigate(url: string, replace?: boolean): Result
  View(): () => Child
}

type Outlet = Signal<RouteMatch | LayoutSlot | null>
interface LayoutSlot {
  shell: MatchedLayout
  props: Signal<RouteMatch>
  child: Outlet
}

// Update only the first changed outlet. Mounted ancestors keep their scopes and
// local DOM state, while their params and query getters observe the new match.
function publish(outlet: Outlet, match: RouteMatch, depth = 0) {
  const shell = match.layouts[depth]
  if (!shell) {
    outlet.value = match
    return
  }
  const old = outlet.value
  if (
    old &&
    'shell' in old &&
    old.shell.layout === shell.layout &&
    old.shell.path === shell.path &&
    old.shell.pattern === shell.pattern
  ) {
    publish(old.child, match, depth + 1)
    old.props.value = match
    return
  }
  const child: Outlet = signal(null)
  publish(child, match, depth + 1)
  outlet.value = { shell, props: signal(match), child }
}

function render(outlet: Outlet, active?: () => boolean): () => Child {
  return () => {
    // A child may already be queued when a second navigation replaces its
    // ancestor. Never set up an obsolete page while waiting for parent cleanup.
    if (active && !untrack(active)) return null
    const slot = outlet.value
    if (!slot) return null
    if ('shell' in slot) {
      return component(slot.shell.layout, {
        get params() {
          return slot.props.value.params
        },
        get query() {
          return slot.props.value.query
        },
        children: render(slot.child, () => outlet.value === slot && (!active || active())),
      })
    }
    const { page, params, query } = slot
    return page ? component(page, { params, query }) : null
  }
}

type Target = string | null
function isPromise(value: GuardResult): value is PromiseLike<GuardDecision> {
  return value != null && typeof (value as PromiseLike<GuardDecision>).then === 'function'
}

/** Create inside a component or root. Fully synchronous guards still return booleans. */
export function createRouter(
  routes: RouteTree,
  options?: RouterOptions<GuardDecision>,
): Router<boolean>
export function createRouter(routes: RouteTree, options?: RouterOptions): Router
export function createRouter(routes: RouteTree, options: RouterOptions = {}): Router {
  const { mode = 'hash', base = '/', beforeEach } = options
  if (mode !== 'hash' && mode !== 'history') throw new Error('Bingo router: unknown mode')
  if (base.includes('?') || (mode === 'hash' && base !== '/')) {
    throw new Error('Bingo router: base requires a history path without a query')
  }
  const resolve = createMatcher(routes)
  const prefix = localURL(base).replace(/\/+$/, '')
  const event = mode === 'hash' ? 'hashchange' : 'popstate'
  const current = signal<string | null>(null)
  const outlet: Outlet = signal(null)
  const pending = signal(false)
  const error = signal<unknown>(null)
  let latest: Promise<boolean>
  let running: AbortController | undefined
  let externalPending: Target = null
  let sequence = 0
  let evaluating = false
  let disposed = false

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

  function guard(
    request: string,
    previous: Target,
    abort: AbortSignal,
    currentRequest: () => boolean,
  ): Target | Promise<Target> {
    if (!beforeEach) return request
    const check = beforeEach
    const seen = new Set<string>()
    const from = previous === null ? null : resolve(previous)
    function step(url: string): Target | Promise<Target> {
      if (seen.has(url) || seen.size >= 16) throw new Error('Bingo router: redirect loop')
      seen.add(url)
      const decide = (action: GuardDecision): Target | Promise<Target> => {
        if (abort.aborted || action === false) return null
        if (action === true || action === undefined) return url
        if (typeof action !== 'string') throw new Error('Bingo router: invalid guard decision')
        return step(localURL(action))
      }
      evaluating = true
      let result: GuardResult
      try {
        result = untrack(() => check(resolve(url), from, abort))
      } finally {
        evaluating = false
      }
      return isPromise(result)
        ? Promise.resolve(result).then((action) => (currentRequest() ? decide(action) : null))
        : decide(result)
    }
    return step(request)
  }

  function transition(request: Target, replace: boolean, external: boolean): Navigation {
    if (disposed) return false
    const previous = untrack(() => current.value)
    if (!external && externalPending !== null && previous !== null) write(previous, true)
    const old = running
    const controller = new AbortController()
    const { signal: abort } = controller
    running = controller
    externalPending = external ? request : null
    old?.abort()
    if (abort.aborted) return false
    pending.value = false
    error.value = null

    function finish() {
      running = undefined
      externalPending = null
      pending.value = false
    }
    // A hash write changes location before the browser sends hashchange.
    // Don't let an older guard overwrite a newer destination in that gap.
    const startURL = beforeEach ? read() : null
    function currentRequest() {
      if (abort.aborted) return false
      if (beforeEach && read() !== startURL) {
        finish()
        controller.abort()
        return false
      }
      return true
    }
    function failed(reason: unknown): boolean {
      if (!currentRequest()) return false
      finish()
      error.value = reason
      if (external && previous !== null) write(previous, true)
      throw reason
    }
    function accept(destination: Target) {
      if (!currentRequest()) return false
      if (destination === null) {
        if (external && previous !== null) write(previous, true)
      } else {
        if (external ? destination !== request : destination !== previous || replace)
          write(destination, replace)
        if (destination !== previous) {
          untrack(() => publish(outlet, resolve(destination)))
          current.value = destination
        }
      }
      finish()
      return destination !== null
    }
    try {
      if (request === null) {
        outlet.value = null
        current.value = null
        finish()
        return false
      }
      if (external && previous === request) {
        finish()
        return true
      }
      const result = guard(request, previous, abort, currentRequest)
      if (!(result instanceof Promise)) return accept(result)
      // A superseded guard may ignore its abort signal or never settle.
      // Race its result so callers can still await cancellation promptly.
      if (!abort.aborted) pending.value = true
      let cancel: () => void
      const cancelled = new Promise<null>((resolve) => {
        cancel = () => resolve(null)
        abort.addEventListener('abort', cancel, { once: true })
        if (abort.aborted) cancel()
      })
      return Promise.race([result, cancelled])
        .then(accept)
        .catch(failed)
        .finally(() => abort.removeEventListener('abort', cancel))
    } catch (reason) {
      return failed(reason)
    }
  }

  function start(request: Target, replace: boolean, external: boolean) {
    if (evaluating) throw new Error('Bingo router: return a redirect instead of calling navigate')
    // Aborting the preceding guard can synchronously start another navigation.
    // Only the newest call may publish its completion promise.
    const id = ++sequence
    let result: Navigation
    try {
      result = transition(request, replace, external)
    } catch (reason) {
      if (sequence === id) {
        latest = Promise.reject(reason)
        void latest.catch(() => {})
      }
      throw reason
    }
    const completion = Promise.resolve(result)
    if (sequence === id) latest = completion
    // Browser events have no caller to catch a rejected promise. The same
    // rejection stays observable via ready and the reactive error getter.
    if (external) void completion.catch(() => {})
    return result
  }

  function sync(change: Event) {
    // A previous hash write can fire after a newer guard has started.
    if (mode === 'hash' && 'newURL' in change && change.newURL && change.newURL !== location.href)
      return
    const request = read()
    if (request !== null) {
      if (externalPending === request) return
      if (externalPending === null && request === untrack(() => current.value)) return
    }
    try {
      start(request, true, true)
    } catch {
      // Errors from synchronous browser guards are available on ready and error.
    }
  }
  onCleanup(() => {
    disposed = true
    window.removeEventListener(event, sync)
    running?.abort()
    running = undefined
    pending.value = false
  })
  start(read(), true, true)
  if (!disposed) window.addEventListener(event, sync)
  return {
    get path() {
      return current.value?.split('?')[0] ?? ''
    },
    get url() {
      return current.value
    },
    get ready() {
      return latest
    },
    get pending() {
      return pending.value
    },
    get error() {
      return error.value
    },
    href: (url: string) => link(localURL(url)),
    navigate: (url: string, replace = false) => start(localURL(url), replace, false),
    View: () => render(outlet),
  }
}
