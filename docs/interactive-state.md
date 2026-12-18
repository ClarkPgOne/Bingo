# Interactive state

The [1.2.0 runtime and starter](release.md) include these APIs. From a parent directory, run `npm create bingox@1.2.0 order-app` to [create a matching app](release.md#create-an-app). The starter provides the TypeScript declarations and JSX transforms. If you already use a 1.0 or 1.1 starter, [upgrade the four vendor packages together](migration.md#upgrade-a-starter-project).

In the framework checkout, run `npm run dev` and select **Quote** to edit a print order. Change the poster price to 14.50 and the quantity to 3. The total becomes $58.50. Switch examples and return to restore the draft. **Save in tab** writes a separate snapshot to session storage after a simulated delay.

## Edit an order

The [complete order editor](../examples/order-editor/Orders.tsx) combines two line items, account switching, back navigation, draft recovery and retry. Copy it to `src/Orders.tsx` in the generated project, import its default export and call `mount(Orders, '#app')`. Supply a POST handler at `/api/orders`. The server must authenticate the account and verify prices and quantities independently of the client.

```tsx
import { mount } from 'bingox'
import { action } from 'bingox/async'
import { Remember, remember } from 'bingox/memory'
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
    if (this.isCurrent()) return response.status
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

function Editor() {
  return (
    <Remember id="order-14" account="demo" version={2}>
      <Order />
    </Remember>
  )
}

mount(Editor, '#app')
```

Supply your own POST endpoint for this example. Replace the example account and record IDs with stable, non-secret identifiers. The [Playground version](../examples/playground/src/demos/Quote.tsx) runs locally. All JSX macros below use named imports and component-level declarations. Import aliases work.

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
- `let field = remember(initial, options)` also works independently. Array and object literals use deep tracking. Use JSON-compatible data. Generated identifiers use the module, component and variable name. The Vite plugin uses project-relative paths under its root. External modules use a distinct digest of the path and the filename. A move to a different location or drive may change this identity. See [draft compatibility](migration.md#moving-from-rc2) before upgrading. When calling the compiler directly, supply a unique project-relative filename. Simultaneous instances receive separate slots in mount order. Supply a stable `key` per record or a distinct wrapper `id` when identity must survive reordering.
- The default `memory` mode stores snapshots at disposal, retaining up to 1,024 entries per page. `session` and `local` save changes during reactive flushes and at disposal. Options on a field override the wrapper. TTL accepts positive milliseconds or strings such as `'30s'`, `'10m'`, `'2h'` and `'1d'`. Expiration is checked on restore. When persistent writes fail, the current tab keeps a bounded in-memory fallback. It cannot restore those failed writes after a reload. If storage was readable at the time of failure, clearing or replacing the persisted draft in another tab supersedes the fallback on the next restore. An expired fallback cannot delete a newer draft first seen after read access resumes.
- Give the wrapper a record `id`, an optional string `account` and a string or numeric schema `version`. A change to any part disposes the old subtree, including its pending actions, before restoring the matching draft. Nested wrappers inherit the outer identity. Each account, record and version has its own storage key. This separates drafts on the same device and provides no encryption or access control.
- Standalone `remember()` calls also accept `account` and `version`. These options are read during setup. Use the wrapper when the identity can change while the page is open. Server rendering uses initial values. A user scroll before the first restoration frame takes precedence over the saved position.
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

For a manual write after an `await`, call `this.isCurrent()` first. The check is true only during the invocation that owns the displayed result. A newer parallel call takes ownership even while earlier work continues. For queued work, ownership changes when the next job starts. Cancellation, completion and disposal end ownership. The framework can discard a late result but cannot reverse a write made by application code.

A button with `action={save}` invokes the handle without arguments. The compiler adds a default button type, tracks `aria-busy`, combines any disabled condition with the pending state and can replace the label via `pending`. A second click in the same turn checks the live pending state before a DOM update runs. Use an explicit click handler to supply arguments.

## Incremental calculations

Import `sumBy`, `countBy`, `avgBy` and `groupBy` from `bingox/compute`. Declare each result as a component-level `const`. Use pure selectors over reactive rows. Empty sums and counts return zero. An empty average returns `NaN`. Groups are a read-only map in input order.

```tsx
const units = sumBy(lines, line => line.units)
const large = countBy(lines, line => line.units > 10)
const average = avgBy(lines, line => line.cents)
const byPrice = groupBy(lines, line => line.cents)
```

The first read observes the array and each distinct item. Editing a tracked field invalidates only the affected selectors. Equal references share one selector and contribute once per occurrence. Structural changes reconcile membership by identity and release removed items on the next read. Use [automatic mode](automatic.md), `remember` with a literal array, or a reactive proxy for in-place edits.

Safe integer totals use deltas. Fractions and unsafe totals use ordered addition over cached contributions. A shared dependency can dirty many rows but only notifies consumers once until the next read. If membership is stable and all affected rows keep their group keys, the existing map and buckets are reused. Structural edits and rebuilding groups can scan the collection. Standard `reduce` keeps its original semantics. For plain TypeScript, use `sumBy.track(() => rows, select)` in a root and read the returned signal's `.value`.

## Input bindings and query parameters

If a server-rendered form is editable during a deferred import, [register the island observer](./server.md#replay-interactions-while-loading) before the first edit. This lets committed and smart bindings distinguish an unfinished composition from an ordinary early edit. A plain text `bind:value` without debounce still updates immediately. Keep the form disabled until hydration if you cannot observe the start of editing.

Use one binding per field. Invalid drafts keep the last valid model and set native custom validity. Check `form.reportValidity()` before saving outside a normal form submission. Validate incoming values on the server as well.

Number and money fields check `min`, `max` and `step` when the field mounts, the model changes or a reactive limit changes. For example, if stock falls from 10 to 5 while an order shows 9 units, the form blocks submission. Correct the quantity or raise the limit to make the field valid again. Express all constraints in model units. For a USD price, `min={125}` means $1.25.

- `bind:number` accepts finite decimal input and rejects integers outside the safe integer range. A text input with `inputmode="decimal"` can display incomplete values.
- `bind:money` stores integer minor units. The currency defaults to USD. Display uses the English (US) currency format. Focus shows the decimal editing value. Blur restores formatting. For USD the integer 1205 displays as $12.05.
- Add `debounce={300}` to text `bind:value` for a 300 ms delay. Validation runs as soon as text is entered. Only the model write is delayed. Composition pauses updates. Blur and submit flush a pending edit before the submit handler runs. Submitting during composition cancels the native submission and keeps the form’s bubbling `onSubmit` handler from saving the previous value. The next valid submit flushes the finished text. A composition ending after blur commits once. If no end event arrives before the field regains focus, it restores the last model value and discards the unfinished preedit. Changing the bound record, property or external value discards an older draft. Disposal cancels the timer.
- Declare a custom codec with a named import of `defineBinding` from `bingox/forms` in the same module. The variable name supplies the binding name. Return `undefined` from `parse` for an invalid draft. A thrown parse error also marks the field invalid. An optional `edit` function controls the focused value.
- `queryParam` reads a string, number or boolean from the URL. Assigning the default removes the parameter. Writes replace the current history entry unless `push: true` is set. Back and Forward restore the model and cancel delayed edits, even when two records have the same search text. A router guard that rejects a pushed edit leaves no duplicate entry in history. The default mode recognizes hash routes starting with `#/`. Specify `mode: 'hash'` or `mode: 'history'` to override detection. For a hash router starting with an empty fragment, explicitly select `mode: 'hash'`. See [editing query parameters](router.md#editing-query-parameters) for guard and focus behavior.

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

## Verify the editor

In the framework checkout, run `npm run test:interactions` after installing the locked Playwright browsers. The test edits a real form before hydration, submits a pending draft, switches accounts during a save, resolves stale work and retries a failed save. It also tests browser Back and Forward with both hash and history URLs. The composition tests use synthetic events. [Physical keyboard checks](mobile.md#physical-validation) are still pending for Android Chrome and iOS Safari.
