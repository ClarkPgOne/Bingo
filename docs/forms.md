# Form bindings

The [1.2 candidate](release.md) adds [numeric and currency inputs, custom codecs, delayed writes and URL parameters](interactive-state.md#input-bindings-and-query-parameters). The bindings below also work in the published 1.1.0 starter.

Use one binding per control. Give each control a label. For checkbox state use `bind:checked`. For a single choice or immediate text updates use `bind:value`. Two additional bindings handle multiple selections and input method editors (IMEs).

```tsx
function Filters() {
  let regions = ['north']
  let query = ''

  return (
    <fieldset>
      <legend>Filter products</legend>
      <label>
        Regions
        <select multiple bind:values={regions}>
          <option value="north">North</option>
          <option value="south">South</option>
        </select>
      </label>
      <label>
        Search
        <input type="search" bind:committed={query} />
      </label>
      <output>{regions.join(', ')} / {query}</output>
      <button type="button" onClick={() => { regions = []; query = '' }}>
        Clear filters
      </button>
    </fieldset>
  )
}
```

The compiler imports the optional `bingox/forms` helper for these bindings in client-rendered views. A single select shares the option observer with multiple selects. Text inputs using `bind:value` and checkboxes using `bind:checked` use only the scalar path. When calling DOM helpers directly for a dynamic select, use `formElement` from `bingox/forms`. The server and hydration compilers handle both new bindings. A component-local `let`, a writable signal property or a writable field on a `reactive()` proxy can hold the model. Omit any competing `value`, `checked` or other binding on the control.

A single `<select bind:value={choice}>` keeps its selected value when options load or change later. If no option matches, the model keeps the requested value and the browser omits the field from the submitted form. A matching option can restore the selection without a synthetic change event. A model value of `""` selects a matching `<option value="">`. If both the named control and that option are enabled, the form submits the empty string. After replacing options, wait for `nextTick()` before reading the control.

A binding updates the model before the same control’s JSX handler, in either attribute order. To normalize an edit, update the model in that handler. For example, with a numeric `quantity`, use `onInput={() => (quantity = Math.max(0, quantity))}` alongside `bind:value={quantity}`. Read the updated model in `onChange` for selects and checkboxes or in `onInput` for text fields bound with `bind:value`. Other DOM updates still run on the next flush.

## Multiple selections

Use `bind:values` with a static `multiple` attribute and a string array. Give options stable, unique string values. A change writes a fresh array in DOM order. The empty selection is `[]`. Disabled options and disabled groups retain their model membership when other selections change. Duplicate values refer to one choice. To change a shallow array from code, assign a new array. For a form reset, set the model explicitly.

The server marks matching options as selected. Hydration adopts an edited selection, including an empty selection, by option value from a matching multiple select. Missing options are discarded from the draft. A pristine control takes its selection from the client model. A DOM observer refreshes newly added and renamed options after mutation delivery. Unmounting releases both the observer and event listeners.

## Committed text

Use `bind:committed` with a string and a textarea or a plain text input. Supported literal input types are `text`, `search`, `tel`, `url`, `email` and `password`. Do not serialize credentials into server HTML.

Outside a composition session, ordinary input events update the model immediately. From `compositionstart` through `compositionend`, the browser owns the visible draft. Model changes during this period leave it in place. When composition ends, the control's current value wins. A final input event with the same text does not write twice. An explicit `onInput` handler still receives intermediate events. Read the model for committed text. Hydration preserves edits made to a matching control before activation. If a keyboard closes without sending `compositionend`, refocusing restores the last model value so the next edit can commit. A late end event before refocus still commits the text.

For a deferred editor, [start the island observer](./server.md#replay-interactions-while-loading) before users can edit. An unfinished composition can then continue across hydration. A standalone `hydrate()` call cannot distinguish an ordinary early edit from a composition whose events it missed.

## Verification

Run `npm run build:lib` followed by `node scripts/forms-smoke.mjs` with Chromium, Firefox and WebKit installed. This checks direct mounting, HTML snapshots, edited controls during hydration and synthetic composition events in browser engines. Follow the [physical validation checklist](mobile.md#physical-validation) for operating system keyboards and real device behavior.
