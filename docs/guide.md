# Components and APIs

## 1. State and expressions

In `.jsx` and `.tsx` files with the Bingo plugin enabled, the compiler transforms top-level variables in capitalized components and default-exported components. It respects lexical scope, so parameters and local declarations with the same name stay independent.

```tsx
import { derived, effect, onCleanup } from '@bingo/core'

export function Greeting() {
  let name = 'Bingo'
  const greeting = derived(() => name.trim() || 'friend')

  effect(() => {
    document.title = greeting
  })

  const id = setTimeout(() => { name = 'World' }, 3000)
  onCleanup(() => clearTimeout(id))

  return (
    <section>
      <input bind:value={name} />
      <p>Hello, {greeting}!</p>
      {name && <button onClick={() => name = ''}>Clear</button>}
    </section>
  )
}
```

- A simple top-level declaration such as `let x = ...` becomes a signal. Assignments, compound assignments, increments and decrements in event handlers write to that signal. Block variables, destructuring declarations and ordinary module variables keep their JavaScript semantics.
- `derived` is a compiler macro. Use a named import and a top-level `const`. Its value is computed on demand and recomputed after dependencies change. Keep the calculation pure.
- Replace objects and arrays with expressions such as `profile = {...profile, name}` and `list = [...list, item]`. Direct mutations such as `profile.name = name` and `list.push(item)` do not notify shallow subscribers. For in-place updates, see [reactive and mutable](deep.md).
- Put state-dependent branches in JSX expressions. A plain `if` during component setup runs only once.
- Use `onClick={handler}` and similar props for native events. Bingo inserts text through `Text` nodes by default. Your application must validate the sources of URL attributes.
- Use `bind:value` on text inputs and single-select dropdowns. If the initial value is numeric, Bingo converts input with `Number`, which turns an empty string into 0. Use `bind:checked` for checkboxes.

## 2. Components, props and lists

```tsx
import { For } from '@bingo/core'

function Label(props: { title: string }) {
  return <span>{props.title}</span>
}

export function List() {
  let rows = [{ id: 1, title: 'A' }, { id: 2, title: 'B' }]
  return (
    <section>
      <button onClick={() => rows = [...rows].reverse()}>Reverse</button>
      <ul>
        <For each={rows} by={row => row.id}>
          {(row, index) => (
            <li>{index() + 1}. <Label title={row().title} /></li>
          )}
        </For>
      </ul>
    </section>
  )
}
```

Dynamic props use getters. Read `props.title` to get the current value. Destructuring captures the initial value. Access child content through `props.children`. The compiler requires explicit props and does not support JSX prop spreading.

The `by` function on `For` must return a stable key unique within the list. The row callback receives two readers, `row()` and `index()`, for the latest values. A new object with the same key replaces the row data and preserves the mounted DOM. Duplicate keys throw an error. Plain `array.map()` can render nodes too, but replacing the array rebuilds the entire expression.

## 3. Reactivity in plain TypeScript

```ts
import { signal, computed, effect, nextTick } from '@bingo/core'

const count = signal(1)
const double = computed(() => count.value * 2)
const stop = effect(() => console.log(double.value))
count.value++
count.value++
await nextTick()
stop()
```

The effect first prints 2. The two synchronous writes are batched and it then prints 6. Signals compare values with `Object.is`. Reading a computed value immediately after a write returns the latest result.

- `effect(fn)` runs immediately and returns a stop function. It collects dependencies again on every run. Reads after an `await` in an asynchronous callback are outside automatic tracking.
- `untrack(fn)` temporarily suspends dependency collection. Writes still work.
- `onCleanup(fn)` releases resources when the owning effect reruns, a branch disappears or the component unmounts. Register it during synchronous setup.
- `createRoot(dispose => ...)` manages subscriptions outside components. Save `dispose` and call it when finished.
- `nextTick()` waits for queued updates to finish. The browser may paint later. Use `flushSync()` only when an external library needs to read the DOM synchronously.

## 4. Shared state, routing and lazy loading

The standalone starter includes core, the store and the Vite plugin. This example also uses the router package from this repository.

```tsx
import { lazy, mount } from '@bingo/core'
import { createStore } from '@bingo/store'
import { createRouter } from '@bingo/router'

const profile = createStore({ name: 'Bingo', online: true })
const About = lazy(() => import('./About'), {
  fallback: () => <p>Loading...</p>,
  error: () => <p>Could not load the page.</p>,
})

function App() {
  const router = createRouter({
    '/': () => <h1>{profile.state.name}</h1>,
    '/users/:id': props => <p>{props.params.id} / {props.query.get('lang')}</p>,
    '/about': About,
    '*': () => <p>Page not found</p>,
  })
  return (
    <main>
      <a href="#/">Home</a>
      <a href="#/users/42?lang=en">User</a>
      <button onClick={() => router.navigate('/about')}>About</button>
      <button onClick={() => profile.patch({ name: 'New name' })}>Rename</button>
      <router.View />
    </main>
  )
}

const unmount = mount(App, '#app')
```

The initial object defines the store fields. `patch` notifies subscribers only for changed fields, and `reset` restores the initial values. Create the router inside a component or root scope so unmounting removes its listeners. Static routes take precedence over parameterized routes. Lazy modules should export a component as the default. Instances share the load request, and a result that arrives after unmounting cannot update the page.
