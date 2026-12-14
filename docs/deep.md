# Nested objects and arrays

Use `reactive` from `@bingo/store` to edit individual fields of a record in place. The standalone starter includes this package and shares one core runtime with the application.

## Inside a component

```tsx
import { reactive } from '@bingo/store'

export function Cart() {
  const cart = reactive({
    user: { address: { city: 'Shanghai' } },
    items: [{ name: 'Coffee', count: 1 }],
  })

  return (
    <section>
      <p>Deliver to {cart.user.address.city}</p>
      <p>
        {cart.items[0].name} × {cart.items[0].count}
      </p>
      <button onClick={() => cart.items[0].count++}>Add one</button>
      <button onClick={() => (cart.user.address = { city: 'Hangzhou' })}>Change address</button>
    </section>
  )
}
```

Keep the proxy in a `const`. Clicking **Add one** notifies only readers of that item's quantity. Replacing the address makes the delivery message read the city from the new address. A component-level `let` uses shallow tracking and works well for replacing an entire value. For flat records with fixed fields managed through `patch` and `reset`, use `createStore`.

## In plain TypeScript

```ts
import { computed, createRoot, effect, nextTick } from '@bingo/core'
import { reactive } from '@bingo/store'

const state = reactive({ lines: [{ price: 5, count: 2 }] })
const dispose = createRoot((stop) => {
  const total = computed(() => state.lines.reduce((sum, line) => sum + line.price * line.count, 0))
  effect(() => console.log(total.value))
  return stop
})

state.lines[0].count++
state.lines.push({ price: 3, count: 1 })
await nextTick()
dispose()
```

The first output is 10. After the two synchronous changes are batched, the output is 18. Reading `total.value` immediately after invalidation recomputes it. `nextTick()` waits for queued updates. Subscriptions created synchronously in a component are disposed on unmount. Outside a component, use `createRoot` to release them together as shown above.

## Updating a whole record

If a row displays one computed result or always refreshes as a whole, subscribe to the record. `mutable` keeps the original object. Inside a synchronous `mutate` callback, you can change data at any depth. Each click below notifies only subscribers to this record.

```tsx
import { mutable } from '@bingo/store'

export function Stock() {
  const row = mutable({ product: { inventory: { count: 10 } } })
  return (
    <button onClick={() => row.mutate(data => { data.product.inventory.count++ })}>
      In stock: {row.value.product.inventory.count}
    </button>
  )
}
```

Reading `row.value` registers a subscription. A direct write such as `row.value.product.inventory.count++` changes the original object without notifying readers. Every `mutate` call notifies subscribers to the whole record when it finishes, even if the callback made no writes or threw an error. There is no rollback. After an asynchronous operation completes, start a new synchronous `mutate` call. For independently editable columns in the same row, prefer field-level tracking with `reactive`. See the [complex workload benchmarks](complex-performance.md) for the trade-offs.

## Proxy creation and first subscription

`reactive(row)` creates only the root proxy. Reading a path such as `row.account.profile` creates nested proxies on demand. The first read inside an effect also establishes dependencies at each level. Measuring only root proxy creation misses that work. The [cross-browser benchmarks](browser-performance.md) measure these stages separately and time the first mount of a complete component independently.

The proxy handler doubles as the first observed field's subscription slot. The proxy waits for a second access before caching a child, saving space on paths that are read only once. A second field and a single membership check each fit in one additional entry. For example, a row that reads `item.name`, `item.price` and `'discount' in item` needs no lookup map. Reading a third value or checking a second key at the same time creates a map for that operation and preserves the existing subscribers. Changing a query after its previous subscriber has stopped can reuse the same entry.

## Tracking scope and cost

- Bingo wraps plain objects and arrays when a branch is first read. It never traverses the whole tree during proxy creation. Aliases share a proxy and circular references work. A single `WeakMap` entry maps each original object to its proxy. Bingo recognizes the underlying object as needed when you pass a proxy back in or assign it to another field. It adds no fields or symbols to the original data.
- Read the full path in JSX, `computed` or `effect`. Saving `const address = cart.user.address` keeps a reference to the original address even if its parent property changes later. Destructured strings and numbers are snapshots too.
- Writes to an existing data property skip notification if `Object.is` reports equality. Adding or deleting a key notifies `Object.keys(obj)` subscribers and readers of the corresponding `key in obj` expression. Reading a missing field subscribes to future writes to it.
- Array indices and `length` have independent subscriptions. `push`, `splice`, writing past the end and shortening `length` notify the affected readers. `delete list[i]` leaves a hole and preserves the length.
- The handler caches one frequently read data property. A cache hit still reads the property with the correct receiver and tracks the current subscriber. A read of the primary scalar or cached child skips the general descriptor and array checks when possible. Changing from an ordinary value to an accessor or a non-writable field uses the full descriptor path. Writes, deletion, truncation and descriptor changes through the proxy invalidate the entry. When a computed value becomes stale it releases its cached result and subscriptions immediately, including any references to cached children on a replaced branch. User cleanup callbacks still run on the next evaluation or disposal. Observers store their first two dependencies directly and pop any remaining entries on reset. A large spill array is released when the observer unsubscribes. Value and membership maps are allocated independently. A shape-only subscription needs neither map. Empty dynamic keys are periodically removed.
- Summing an entire array or serializing a complete object subscribes to every field read. For long lists, let rows read their own fields and calculate list-wide aggregates in a separate computed value.

## Limits

Assign and delete through the proxy. Writing directly to the original object, changing its prototype or calling `Object.defineProperty` bypasses normal notifications. Dates, `Map`, `Set` and ordinary class instances retain their original identities. Replace the containing property to update the view. Non-configurable, non-writable data properties must also return their original values, so branches under frozen objects with those descriptors remain unwrapped.
