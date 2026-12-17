# Trace updates in development

Run `npm run dev`, open **Counter** and press **+**. The newest entries appear first. The first click shows a state write from 0 to 1, a calculation from 0 to 2 with `count` as its input, and a DOM batch containing two text changes. The example keeps the latest 30 entries. Use **Clear** to discard the history.

## Follow a cart update

Open **Cart** in development and change the notebook quantity from 1 to 2. The write to `items[0].quantity` changes the subtotal from 20 to 32. Shipping drops from 3 to 0 when the order qualifies for free shipping, so the total changes from 23 to 32.

The subtotal reads the array, its length, and each row's price and quantity. The playground previews the first three input names. The event received by `trace` contains the full list. See [browser tools](devtools.md) for another way to inspect events.

Explicit debug labels can be empty strings. Omitting the optional label disables tracing for that signal or store.

## Instrument a component

Use the Vite plugin in the application that compiles the component.

```ts
import bingox from '@bingox/vite-plugin'

export default {
  plugins: [
    bingox({ debug: (file) => file.endsWith('/Counter.tsx') || file.endsWith('/Cart.tsx') }),
  ],
}
```

Wrap the synchronous setup that creates the cells you want to observe.

```ts
import { mount } from 'bingox'
import { trace } from 'bingox/debug'
import Counter from './Counter'

const dispose = import.meta.env.DEV
  ? trace(
      () => mount(Counter, '#app'),
      (event) => console.log(event),
    )
  : mount(Counter, '#app')
```

The plugin instruments matching client modules only in development. The production build, SSR transform and compiled-source viewer omit this instrumentation. A direct compiler call can use `compile(source, { debug: true })` explicitly.

## Trace deep state

In [automatic mode](automatic.md), the compiler routes object and array declarations through `@bingox/store/debug` for matching development modules. A `const` collection uses `reactive`. A replaceable `let` collection uses `deepSignal`. Both reuse the store's existing proxies. The ordinary production store keeps its normal read and write paths.

For an instrumented component such as this one, a click records a write to `cart.item.quantity` and then a change to `total` when the text binding reads it.

```tsx
export default function Cart() {
  'use bingox'
  const cart = { item: { price: 12, quantity: 1 } }
  const total = cart.item.price * cart.item.quantity
  return <button onClick={() => cart.item.quantity++}>Total ${total}</button>
}
```

- A path starts with the local variable name. Field names use dots, array positions use brackets and unusual string keys use quoted brackets. For example, `cart["unit price"]` is a single field.
- Paths are discovered on access. A shared object keeps its proxy identity and uses its most recently observed path within a traced collection. Cycles keep their ancestor path. A path describes a location at the time of access. It does not identify a row across future moves.
- Array operations can produce several events for changed indices and length. Removing a branch or replacing the collection detaches its observed paths. Nested properties of a new object become observable as they are read.
- Assignments and deletes through the proxy are visible. Direct changes to raw data, descriptor changes, native object internals, and writes through custom setters without observable backing fields are outside the trace. No getter is evaluated solely to produce a preview.

## Interpret events

- A `state` event records a signal or observed field change immediately. A `computed` event records a changed result when the calculation actually runs. Initial reads and equal results produce no events.
- `name` is the local variable name or the observed property path. `before` and `after` are string previews. Objects and functions stay opaque. `inputs` lists the direct named reads collected for that calculation. Untracked reads are excluded.
- Capture runs synchronously inside the current component or root. The owner releases the listener on disposal. Mounting a later asynchronous branch requires a new capture. Explicit calls to the ordinary store helpers and arbitrary JavaScript variables do not automatically opt in.
- The playground separately observes the preview with `MutationObserver`. A batch counts browser mutation records. Browser property writes, paint timing and a complete causal graph are outside this count.
- Keep listeners observational and avoid capturing sensitive input. The playground instruments Counter and Cart. Keep secrets out of traced modules because primitive values can appear in previews.

Run `npm run test:debug` for the development browser check and see [Examples.tsx](../examples/playground/src/Examples.tsx) and [Cart.tsx](../examples/playground/src/demos/Cart.tsx) for the integration.
