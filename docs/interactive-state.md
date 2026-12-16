# Interactive state

These APIs are available only in the **v1.2 workspace preview**. Run `npm run create:preview -- ../preview-app` in the development checkout for a standalone copy. Its four private vendor packages use `1.2.0-dev.0` so a mixed set can be detected during installation. The 1.1 starter and release archives exclude these APIs. In the framework checkout, run `npm run dev` and select **Quote** to edit a print order. Change the poster price to 14.50 and the quantity to 3. The total becomes $58.50. Switch examples and return to restore the draft. **Save in tab** writes a separate snapshot to session storage after a simulated delay.

## Edit an order

```tsx
import { mount } from 'bingox'
import { action } from 'bingox/async'
import { remember } from 'bingox/memory'
import { sumBy } from 'bingox/compute'

function Order() {
  let lines = remember([{ cents: 1205, units: 2 }], {
    key: 'order-draft', storage: 'session', ttl: '30m'
  })
  const total = sumBy(lines, line => line.cents * line.units)
  const save = action(async function () {
    const response = await fetch('/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(lines),
      signal: this.signal,
    })
    if (!response.ok) throw new Error('Save failed')
    return response.status
  })
  return (
    <section>
      <label>Unit price <input bind:money={lines[0].cents} currency="USD" /></label>
      <label>Units <input bind:number={lines[0].units} min="1" step="1" /></label>
      <output>{(total / 100).toFixed(2)}</output>
      <button action={save} pending="Saving...">Save</button>
      {save.error != null && <button onClick={() => save.retry()}>Retry</button>}
    </section>
  )
}

mount(Order, '#app')
```

Supply your own POST endpoint for this example. The [Playground version](../examples/playground/src/demos/Quote.tsx) runs locally. All JSX macros below use named imports and component-level declarations. Import aliases work.

## Restore a view

Wrap the page under its owning route. Each mount creates fresh DOM and subscriptions.

```tsx
import { Remember, remember } from 'bingox/memory'

function Inventory() {
  let page = 1
  let search = remember('')
  return (
    <section>
      <input bind:value={search} debounce={200} />
      <button onClick={() => page++}>Page {page}</button>
    </section>
  )
}

function InventoryRoute() {
  return <Remember id="stock" include={['page']} ttl="10m" scroll><Inventory /></Remember>
}
```

- `<Remember>` captures local `let` declarations initialized with string, number or boolean literals. Use `include` to select field names. For session and local storage only listed fields and explicit `remember()` declarations are persisted. Set `scroll` to true for the window or pass a CSS selector for a scroll container.
- `let field = remember(initial, options)` also works independently. Array and object literals use deep tracking. Use JSON-compatible data. Generated identifiers use the module, component and variable name. Simultaneous instances receive separate slots in mount order. Supply a stable `key` per record or a distinct wrapper `id` when identity must survive reordering.
- The default `memory` mode stores snapshots at disposal, retaining up to 1,024 entries per page. `session` and `local` save changes during reactive flushes and at disposal. Options on a field override the wrapper. TTL accepts positive milliseconds or strings such as `'30s'`, `'10m'`, `'2h'` and `'1d'`. Expiration is checked on restore. Storage restrictions or quota failures can prevent persistent writes.
- Changing a wrapper `id` disposes its children before restoring the next scope. Include a stable account and record identifier when drafts must be isolated. Use a new key for a new data schema. Server rendering uses initial values.
- Treat stored data as untrusted input. By default, restoration checks primitive types and required nested fields against the initializer. Nonempty arrays use their initial entries as samples, with the first entry as the fallback for additional rows. Empty arrays provide no item schema. Supply `validate(value: unknown)` to replace the shape check with application-specific validation, including allowed ranges and collection sizes. A failed or throwing check leaves the initial state intact. Snapshot data containing non-finite numbers or keys named `__proto__`, `constructor` or `prototype` is rejected. Unserializable changes are skipped.
- Keep secrets out of remembered data and URLs. Use a separate local `let` for passwords. The compiler excludes fields directly bound to a recognizable password input from automatic capture, debug state events and hot restoration. It rejects direct password bindings to `remember` or `queryParam`. Custom inputs, indirect assignments and runtime-only input types require the application to enforce this separation. Server HTML omits password input values.

## Run an action

Create an action during setup or inside `createRoot`. Call it with normal arguments. The returned promise resolves to the result on success and to `undefined` on failure or cancellation. Read `pending`, `data`, `success` and `error` in JSX. Starting a request clears the previous outcome.

| Mode | Behavior |
| --- | --- |
| `exclusive` | The default. Concurrent calls share the active promise. |
| `latest` | Abort the previous job before invoking its replacement. Only the newest result is published. |
| `queue` | Start jobs in call order, including after a failure. |
| `parallel` | All callers receive their own results. The latest start owns the displayed outcome. Pending stays true until all runs finish. |

Pass the policy as the second argument, for example `action(search, { mode: 'latest' })`. Use an ordinary function to pass `this.signal` to cancellable work. `cancel()` aborts active calls, discards queued jobs and ignores late completions. `retry()` reuses the most recent accepted arguments. `reset()` also clears this history. Disposal resets and disables the handle. Tasks must honor the signal to stop their own side effects. Cancelling a call cannot undo an operation a server has already accepted.

A button with `action={save}` invokes the handle without arguments. The compiler adds a default button type, tracks `aria-busy`, combines any disabled condition with the pending state and can replace the label via `pending`. Use an explicit click handler to supply arguments.

## Incremental calculations

Import `sumBy`, `countBy`, `avgBy` and `groupBy` from `bingox/compute`. Declare each result as a component-level `const`. Use pure selectors over reactive rows. Empty sums and counts return zero. An empty average returns `NaN`. Groups are a read-only map in input order.

```tsx
const units = sumBy(lines, line => line.units)
const large = countBy(lines, line => line.units > 10)
const average = avgBy(lines, line => line.cents)
const byPrice = groupBy(lines, line => line.cents)
```

The first read observes the array and each distinct item. Editing a tracked field invalidates only the affected selectors. Equal references share one selector and contribute once per occurrence. Structural changes reconcile membership by identity and release removed items on the next read. Use [automatic mode](automatic.md), `remember` with a literal array, or a reactive proxy for in-place edits.

Safe integer totals use deltas. Fractions and unsafe totals use ordered addition over cached contributions. Structural edits and rebuilding groups can scan the collection. Standard `reduce` keeps its original semantics. For plain TypeScript, use `sumBy.track(() => rows, select)` in a root and read the returned signal's `.value`.

## Input bindings and query parameters

Use one binding per field. Invalid drafts keep the last valid model and set native custom validity. Use `reportValidity()` when saving through a button outside ordinary form submission.

- `bind:number` accepts finite decimal input and rejects integers outside the safe integer range. Set `min`, `max` and `step` in model units. A text input with `inputmode="decimal"` can display incomplete values.
- `bind:money` stores integer minor units. The currency defaults to USD. Display uses the English (US) currency format. Focus shows the decimal editing value. Blur restores formatting. For USD the integer 1205 displays as $12.05.
- Add `debounce={300}` to text `bind:value` for a 300 ms delay. Composition pauses updates. Blur and submit flush a pending edit. Changing the bound record, property or external value discards an older draft. Disposal cancels the timer.
- Declare a custom codec with a named import of `defineBinding` from `bingox/forms` in the same module. The variable name supplies the binding name. Return `undefined` from `parse` for an invalid draft. A thrown parse error also marks the field invalid. An optional `edit` function controls the focused value.
- `queryParam` reads a string, number or boolean from the URL. Assigning the default removes the parameter. Writes replace the current history entry unless `push: true` is set. Back and Forward restore the model. The default mode recognizes hash routes starting with `#/`. Specify `mode: 'hash'` or `mode: 'history'` to override detection. For a hash router starting with an empty fragment, explicitly select `mode: 'hash'`. See [editing query parameters](router.md#editing-query-parameters) for guard and focus behavior.

```tsx
import { defineBinding, queryParam } from 'bingox/forms'

const percent = defineBinding({
  format: (value: number) => Math.round(value * 100) + '%',
  parse: (text: string) => /^\d+%?$/.test(text) ? parseInt(text, 10) / 100 : undefined,
})

function Filters() {
  let keyword = queryParam('q', '')
  let page = queryParam('page', 1, { push: true })
  let rate = 0.85
  return (
    <section>
      <input aria-label="Search" bind:value={keyword} debounce={300} />
      <input aria-label="Rate" bind:percent={rate} />
      <button onClick={() => page++}>Page {page}</button>
    </section>
  )
}
```
