# Routing

Create a router in component setup or inside `createRoot`. Bingo removes the browser listener when its owner is disposed. The default hash mode works on a static host. For example, `router.href('/items/7')` returns `#/items/7`. Render the active page with `<router.View />`.

## History mode

Use history mode for URLs like `/shop/items/7?tab=stock`. Configure the host to serve the application entry on direct requests under `/shop/`, including nested paths. Keep assets and API routes outside the rewrite.

```tsx
import { createRouter, type Routes } from '@bingo/router'

const routes: Routes = {
  '/': () => <h1>Catalog</h1>,
  '/items/new': () => <h1>New item</h1>,
  '/items/:id': ({ params, query }) => (
    <h1>
      Item {params.id} · {query.get('tab') ?? 'overview'}
    </h1>
  ),
  '*': () => <h1>Page not found</h1>,
}

function App() {
  const router = createRouter(routes, {
    mode: 'history',
    base: '/shop',
    beforeEach(to) {
      if (to.path === '/catalog') return '/'
      if (to.path === '/items/new' && !window.confirm('Create an item?')) return false
    },
  })
  return (
    <main>
      <a href={router.href('/')}>Catalog</a>
      <button onClick={() => router.navigate('/items/7?tab=stock')}>View stock</button>
      <router.View />
    </main>
  )
}
```

Application URLs start with a single slash and omit the deployment base, origin and fragment. Use `encodeURIComponent` for dynamic segments. `router.href(url)` generates a link without navigating. Ordinary anchors retain browser behavior, including a document load in history mode. Use `router.navigate(url)` to change pages within the current document or `router.navigate(url, true)` to replace the current entry. The router listens to Back and Forward through `popstate` in history mode and `hashchange` in hash mode.

Read `router.path` for the application path and `router.url` to include the query. Both are reactive. When the browser is outside the history base or the initial route was rejected, the view is empty, `path` is an empty string and `url` is `null`.

## Guards and redirects

The optional synchronous `beforeEach(to, from)` guard runs on the initial route, programmatic navigation and changes from the browser. `from` is `null` until the first accepted route. During a redirect chain the original source stays the same.

- Return `true` or nothing to allow a route.
- Return `false` to cancel. A programmatic cancellation leaves history unchanged and `navigate` returns `false`. For a browser-initiated change with a previously active page the router replaces the destination entry with the previous URL. This can leave adjacent history entries with the same URL.
- Return another application URL to redirect. Only the final destination is written. A repeated destination or more than 16 guard evaluations raises an error.

Guards must finish synchronously. Return a redirect instead of invoking `navigate` inside the guard. Enforce permissions on the server as well.

## Match a request

Use `matchRoute` without browser globals or a mounted component. Strip the deployment prefix before matching.

```ts
import { matchRoute } from '@bingo/router'

const match = matchRoute(routes, '/items/7?tab=stock')
const { page, pattern, params, query } = match
// pattern === '/items/:id', params.id === '7', query.get('tab') === 'stock'
```

An exact path wins over a parameter pattern. Patterns match a whole path in declaration order. Each colon parameter captures one nonempty segment and decodes it after splitting. Invalid percent escapes in a parameter skip that match. Use `*` for a fallback. With no match and no fallback, `pattern` is `null` and `page` is `undefined`. Each call gets fresh parameters and a `URLSearchParams` instance. Matching alone invokes neither the page nor a guard.
