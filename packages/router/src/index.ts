import { component, onCleanup, signal, type Component } from '@bingo/core'

export type Routes = Record<
  string,
  Component<{ params: Record<string, string>; query: URLSearchParams }>
>

function match(routes: Routes, url: string) {
  const [path, ...search] = url.split('?')
  const query = new URLSearchParams(search.join('?'))
  if (Object.hasOwn(routes, path)) return { page: routes[path], params: {}, query }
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
    if (fits) return { page: routes[pattern], params, query }
  }
  return { page: routes['*'], params: {}, query }
}

/** A hash router for static hosts. Instantiate inside a root so listeners have an owner. */
export function createRouter(routes: Routes) {
  const read = () => location.hash.slice(1) || '/'
  const current = signal(read())
  const sync = () => {
    current.value = read()
  }
  onCleanup(() => window.removeEventListener('hashchange', sync))
  window.addEventListener('hashchange', sync)
  return {
    get path() {
      return current.value.split('?')[0]
    },
    navigate(url: string, replace = false) {
      if (!url.startsWith('/')) throw new Error('Bingo router: expected a path starting with /')
      if (replace) history.replaceState(history.state, '', '#' + url)
      else location.hash = url
      sync()
    },
    View: () => () => {
      const { page, params, query } = match(routes, current.value)
      return page ? component(page, { params, query }) : null
    },
  }
}
