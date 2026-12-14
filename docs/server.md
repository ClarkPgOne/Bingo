# Server rendering and hydration

Run `npm run dev:server` and open the local address. The [product page](../examples/server/src/entry-server.tsx) renders a different cover for `/?finish=clay` and `/?finish=ink`. Each choice works through an ordinary link with JavaScript disabled. Only the calculator needs the interactive code. Its loader waits for the estimate to enter the viewport.

## Build the example

```sh
npm run build:server
npm run preview:server
```

The build writes a client manifest and hashed browser assets under `examples/server/dist/client`. The bundled Node renderer lives in `dist/server/entry-server.mjs` inside the example. The [preview](../examples/server/preview.mjs) binds to loopback on port 5175, renders each request and serves only manifest-listed styles and scripts. The development server uses Vite's module loader. The local preview leaves deployment, public routing, caching policy and monitoring to the host application.

## Generate HTML

Use `bingo({ server: true, hydrate: true })` for an app with separate client and SSR entries. Vite selects the string renderer during SSR. The matching browser transform emits hydration helpers. You can limit `hydrate` to matching filenames with a predicate. Include every JSX module in the interactive subtree. For direct compilation use `compile(source, { server: true })` on the server and `compile(source, { hydrate: true })` on the client.

```tsx
import { renderToString } from '@bingo/core/server'

export function render(name: string) {
  return renderToString(() => <main><h1>{name}</h1></main>)
}
```

Create request-specific state inside the render callback. Each call disposes its reactive scope on success and failure. The renderer escapes text and attribute values, omits event handlers and refs, and supports fragments, keyed lists, simple bindings and ordinary HTML elements. Place the result in an HTML body context. Use trusted application styles and validate context-sensitive data such as URLs.

The renderer rejects promise children, SVG, MathML, script and style elements, embedded documents and several other special HTML contexts. Keep browser APIs and browser-only side effects out of server setup.

## Render form controls

```tsx
function Editor() {
  let size = 2
  let note = 'Line one\nLine two'
  return (
    <>
      <select name="size" bind:value={size}>
        <optgroup label="Sizes">
          <option value="1">Small</option>
          <option value="2">Large</option>
        </optgroup>
      </select>
      <textarea name="note" bind:value={note} />
    </>
  )
}
```

- A single select accepts `value` or `bind:value`. The server marks the first matching option as selected, including through groups, fragments and keyed lists. Without an explicit option value, matching uses the label with HTML whitespace collapsed. Choose distinct, stable option values and include the initial value in the options. With no match the browser can choose a default before activation.
- Hydration compares the live selection with the parsed default. An edited choice seeds a two-way binding only if the choice is still present and enabled. A pristine control follows client state. For a multiple select, bind a string array with [`bind:values`](forms.md#multiple-selections). To handle changes yourself, set `selected` on individual options.
- Textarea and option children must be text. A textarea preserves an initial newline and uses LF for both CRLF and CR line endings. Use `bind:value` to preserve edits made before activation. Text children set the default text.

## Stream independent sections

```tsx
import { defer, renderToStream } from '@bingo/core/server'

export function stream(signal: AbortSignal) {
  return renderToStream(
    [
      () => <h1>Inventory</h1>,
      defer(
        async (requestSignal) => {
          const response = await fetch('https://example.com/count', { signal: requestSignal })
          if (!response.ok) throw new Error('Unable to load the product count')
          return response.text()
        },
        (count) => <p>{count} products</p>,
      ),
    ],
    signal,
  )
}
```

The heading is ready on the first pull. The second pull starts the loader. Each `defer(load, view)` runs its asynchronous loader outside the reactive scope, passes the stream's optional signal to it and renders the result inside a fresh synchronous scope. The renderer escapes text, applies that request's options and disposes the scope before yielding the chunk. Register reactive cleanups in the view. Use `try` and `finally` inside the loader for its own resources.

`renderToStream` also accepts synchronous and asynchronous iterables of views. An asynchronous producer can await data before yielding a view. A synchronous producer can yield a promise that resolves to a view. Prefer `defer` for fallible I/O. A promise created ahead of time can reject before the stream reads that section, so its creator must handle early rejections.

An early break closes the producer. To interrupt a pending pull or data load, abort the stream signal. The stream stops waiting, skips late results and requests producer cleanup. Pass the signal through to I/O so the underlying operation can stop as well. A failed section rejects the current pull and leaves earlier chunks intact. Sections arrive in source order. Promise children inside JSX and asynchronous views passed directly to `renderToString` remain unsupported.

The example sends the product and estimate as two sections. Its [HTTP adapter](../examples/server/respond.mjs) waits for socket capacity, aborts when the client disconnects and keeps the trusted document shell separate. After the response starts, a rendering failure closes the response.

## Reuse a region

The [browser entry](../examples/server/src/boot.ts) observes the host with `activateWhenVisible` from `@bingo/core/island`. The [loaded module](../examples/server/src/activate.tsx) uses the same [quantity component](../examples/server/src/Quantity.tsx) as the server.

```tsx
import { hydrate } from '@bingo/core/hydrate'
import { Quantity } from './Quantity'

export default function activate(host: Element) {
  return hydrate(() => <Quantity active={true} />, host, {
    onMismatch: ({ kind }) => console.warn('Hydration repair', kind),
  })
}
```

`hydrate(view, host, options)` accepts a host element or selector and returns an idempotent disposer. Mount and hydration share container ownership. Disposing a root removes its listeners, subscriptions and content. A later root can take over the container.

- Matching HTML elements are reused in document order. The runtime can split a merged text node, attach dynamic bindings, update attributes, insert missing elements and remove unexpected content. The optional callback reports structural and text repairs with `kind`, `parent`, `actual` and an optional `expected`. Normal attribute updates do not trigger it.
- An edited two-way text field, textarea or checkbox seeds its binding from the live control. A matching field keeps its focus and selection. A replaced control starts fresh. Use stable IDs, names and ordinary input types. Changes to these fields between server output and activation prevent draft reuse, including when they come from reactive expressions. File inputs cannot use `bind:value`.
- By default, the renderer omits row keys. Send the same initial data in the same order on both sides, especially for editable lists. After activation, inserted rows and reorders use the normal key identity contract. Duplicate keys throw.
- Keep action buttons disabled until activation. Clicks before the code loads are not replayed. Views compiled for ordinary DOM creation can create fresh nodes. Enable the hydration transform throughout the subtree you want to reuse.

`island.activate()` starts loading immediately. Repeated calls share the same attempt. `island.ready` resolves to `'active'` or `'disposed'` and rejects on load or mount errors. `island.dispose()` stops observation, prevents late activation and releases a mounted view. Browsers without `IntersectionObserver` start loading immediately.

## Match rows when the initial order changes

An inventory editor might receive an updated product list before its client code loads. Enable `keyed` on the server and client so each draft follows its product even if another product appears first.

```tsx
// Server entry
const html = renderToString(() => <Inventory rows={snapshot} />, { keyed: true })

// Browser entry
const dispose = hydrate(() => <Inventory rows={latest} />, '#inventory', { keyed: true })
```

Use a stable, unique public string or number for each `<For by={item => item.id}>` or keyed JSX map. Numeric `1` and string `'1'` are distinct. Symbols have no portable identity, so their rows mount fresh. The streaming equivalent is `renderToStream(sections, signal, { keyed: true })`.

**Treat every serialized key as public.** The option covers every keyed list created inside the render callback. It emits HTML comments with reversible key encodings. Keep secrets and private identifiers out of keys. Preserve comments during HTML minification and use valid nesting.

For direct `<tr>` children of a table, browsers insert a `<tbody>` when parsing the first row. Hydration keeps that body in place and reconnects split list markers without detaching the rows. Use an explicit `<tbody>` for initially empty lists, conditional groups or mixed table sections so each list has a stable parent. Other browser repairs of invalid table markup can move content outside the table and prevent reuse.

Hydration detects intact comments automatically. It matches rows within their list, including nested lists and rows with multiple nodes. Matching controls can retain drafts, focus and selection. Missing rows mount fresh and deleted rows lose their drafts. The runtime clears key metadata after matching. A changed row sequence or malformed markers produce a `list` mismatch report.

Setting `keyed: true` on the client also protects against stripped markers. If the list boundaries survive but the row markers are ambiguous, the runtime recreates only that list. Without reliable boundaries it recreates the remaining siblings inside the nearest marked row or parent element. A dedicated list container limits the extent of this repair.

Run `npm run test:server` to exercise both builds in three engines. Checks include separate requests, no-script navigation, deferred downloads, element identity, an edited input with a selection, keyed table row moves before and after activation, textarea line endings, a grouped select, local repair and subsequent reactive updates.
