import type { Child, Component } from 'bingox'

export type RouteProps = { params: Record<string, string>; query: URLSearchParams }
export type Routes = Record<string, Component<RouteProps>>
export interface LayoutProps extends RouteProps {
  /** A reactive outlet. Render once inside the layout. */
  children: () => Child
}
export interface RouteTree {
  [path: string]: Component<RouteProps> | { layout: Component<LayoutProps>; children: RouteTree }
}
export interface MatchedLayout {
  pattern: string
  path: string
  layout: Component<LayoutProps>
}
export interface RouteMatch extends RouteProps {
  url: string
  path: string
  pattern: string | null
  page: Component<RouteProps> | undefined
  layouts: readonly MatchedLayout[]
}

// Resolve dot segments before adding the deployment prefix. Avoid hrefs that can
// turn into network-path references, including after URL normalization.
export function localURL(url: string) {
  if (!url.startsWith('/') || url.startsWith('//') || /[\\#\t\r\n]/.test(url)) {
    throw new Error('BingoX router: expected a path starting with / and no origin or fragment')
  }
  const { pathname, search } = new URL(url, 'https://bingo.invalid')
  if (pathname.startsWith('//')) throw new Error('BingoX router: invalid path')
  return pathname + search
}

type Layout = Omit<MatchedLayout, 'path'> & { depth: number }
type Route = {
  pattern: string
  parts: string[]
  layouts: Layout[]
  page: Component<RouteProps>
}
const partsOf = (path: string) => (path === '/' ? [] : path.slice(1).split('/'))

function capture(parts: string[], segments: string[]) {
  const params: Record<string, string> = Object.create(null)
  for (const [i, part] of parts.entries()) {
    if (part.startsWith(':')) {
      if (!segments[i]) return
      try {
        params[part.slice(1)] = decodeURIComponent(segments[i])
      } catch {
        return
      }
    } else if (part !== segments[i]) return
  }
  return params
}

// Flatten once per router. Never cache request-specific parameter or query objects.
export function createMatcher(routes: RouteTree) {
  const pages = new Map<string, Route>()
  const dynamic: Route[] = []
  const fallback: Route[] = []
  const ancestors = new Set<RouteTree>()

  function visit(table: RouteTree, parent: string, layouts: Layout[]) {
    if (!table || typeof table !== 'object' || ancestors.has(table))
      throw new Error('BingoX router: invalid or circular route tree')
    ancestors.add(table)
    const entries = Object.entries(table)
    // A literal child can still have a parameterized parent. Prefer it to
    // dynamic siblings just as we do for an exact flat page.
    if (layouts.length)
      entries.sort(([a], [b]) => Number(a.includes(':')) - Number(b.includes(':')))
    for (const [key, value] of entries) {
      if (
        key !== '*' &&
        ((!layouts.length && !key.startsWith('/')) || key.includes('//') || /[?#\\]/.test(key))
      )
        throw new Error('BingoX router: invalid route pattern ' + key)
      const child = key.replace(/^\//, '')
      const path = child ? parent + '/' + child : parent || '/'
      if (path.includes(':')) {
        const names = partsOf(path).filter((part) => part.startsWith(':'))
        if (names.includes(':'))
          throw new Error('BingoX router: unnamed route parameter in ' + path)
        if (new Set(names).size !== names.length)
          throw new Error('BingoX router: duplicate route parameter in ' + path)
      }
      if (typeof value === 'function') {
        if (key === '*') {
          fallback.push({
            pattern: parent ? parent + '/*' : '*',
            parts: partsOf(parent || '/'),
            layouts,
            page: value,
          })
          continue
        }
        if (pages.has(path)) throw new Error('BingoX router: duplicate route ' + path)
        const record = { pattern: path, parts: partsOf(path), layouts, page: value }
        pages.set(path, record)
        if (record.parts.some((p) => p.startsWith(':'))) dynamic.push(record)
      } else {
        if (key === '*' || !value || typeof value.layout !== 'function')
          throw new Error('BingoX router: expected a page or layout for ' + path)
        const prefix = path.replace(/\/$/, '')
        visit(value.children, prefix, [
          ...layouts,
          { layout: value.layout, pattern: prefix || '/', depth: partsOf(prefix || '/').length },
        ])
      }
    }
    ancestors.delete(table)
  }
  visit(routes, '', [])
  fallback.sort((a, b) => b.parts.length - a.parts.length || b.layouts.length - a.layouts.length)

  return function resolve(url: string): RouteMatch {
    const [path, ...search] = url.split('?')
    const query = new URLSearchParams(search.join('?'))
    const segments = partsOf(path)
    const result = (record?: Route, params: Record<string, string> = {}): RouteMatch => ({
      url,
      path,
      pattern: record?.pattern ?? null,
      params,
      query,
      page: record?.page,
      layouts:
        record?.layouts.map(({ pattern, layout, depth }) => ({
          pattern,
          layout,
          path: '/' + segments.slice(0, depth).join('/'),
        })) ?? [],
    })
    const exact = pages.get(path)
    if (exact && !exact.parts.some((p) => p.startsWith(':'))) return result(exact)
    for (const record of dynamic) {
      if (segments.length !== record.parts.length) continue
      const params = capture(record.parts, segments)
      if (params) return result(record, params)
    }
    for (const record of fallback) {
      if (segments.length < record.parts.length) continue
      const params = capture(record.parts, segments)
      if (params) return result(record, params)
    }
    return result()
  }
}

/** Match an application path on the server or in a browser without setting up a listener. */
export function matchRoute(routes: RouteTree, url: string): RouteMatch {
  return createMatcher(routes)(localURL(url))
}
