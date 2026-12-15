# Architecture and performance

## What happens when you click a button

1. The Vite plugin runs Babel before TSX transformation. The compiler identifies mutable bindings and `derived` macros at the top level of each component. It rewrites reads and assignments by binding identity.
2. JSX elements compile to `element()` calls. Dynamic expressions run when read. Dynamic props use getters, while literals and stable function parameters pass through directly. The compiler hoists static subtrees into lazy module-level templates and clones them on mount.
3. Component setup creates real DOM nodes. Each dynamic text or attribute binding has its own subscription. Ordinary dynamic text uses one `Text` node. Structural content gets boundary markers as needed.
4. `count++` updates its signal. Computed values become stale immediately. The scheduler queues effects in a microtask and deduplicates them by function identity. A task that runs more than 100 times in one flush triggers an error.
5. Each binding reads the latest state and writes to `Text.data` only when the text changes. A different UTF-16 length proves the text changed without a DOM string read. Equal lengths still require a live comparison. Switching branches, removing rows and unmounting the root clean up the corresponding subscriptions and event handlers.

For example, the compiler turns `let count = 0` into `let count = signal(0)` and the text expression `{count}` into the reader `() => count.value`. Select **Compiled** in the playground to see the Babel output. Vite strips any remaining type annotations later.

[Automatic mode](automatic.md) uses lexical bindings to recognize state reads, then reuses computed values, proxy handlers and the existing list reconciler. The compiler imports store helpers only when it encounters eligible data literals. [Server transforms](server.md) skip DOM templates and emit string-renderer helpers. The optional server, hydration, island, debug, devtools, embed and frame entries are separate from the main core size budget. Hydration matches the server tree in order and attaches live bindings to the matched nodes. Opt-in keyed markers associate server-rendered row ranges with public keys across moves, insertions and removals. Ordinary client rendering keeps its existing templates.

## First mount

A standard HTML element with no attributes and a single dynamic expression can accept a reader directly, avoiding a child array. If the expression reads `.value` on a previously declared `const` with a stable reference, the compiler can pass the object itself. When a plain signal initially holds a string, number or bigint, the element helper links a fresh text binding directly to its first source. The binding reads the signal through its dependency link. The binding constructor registers it with the current owner for cleanup without a second link back to the owner. A signal reserves the first subscriber slot alongside its value. Generic dependencies allocate this property on demand. The same subscription method handles later readers. A projected row belongs to its list and skips this registration. If the value becomes a structured child, the binding captures its source in a reader before switching to normal dependency tracking. For small arrays of child nodes the runtime uses `insertBefore` with the current anchor. A null anchor appends to the parent. Mixed results keep their original order at live boundaries. Arrays of 32 or more children pass through a fragment to limit repeated form-owner work. A direct string or numeric update keeps its subscription and writes only when the current text differs. Other updates follow the general path and can switch to arrays, elements or empty content. Getters, computed values and mutable receivers retain normal dependency tracking. SVG, custom elements and scripts retain the general binding path.

If the root view returns one DOM node, the runtime can attach it directly to the host. Recursive component setup passes arguments to `untrack`, preserving cleanup ownership and avoiding a forwarding closure for each child.

## Static structure and dynamic content

The compiler collects ordinary HTML subtrees with literal attributes. A dynamic region can participate when it owns all children of its element. The compiler creates a single lazy template for the outermost eligible tree, then emits direct child paths to the empty hosts in each deep clone. Expressions run per instance, under that instance's cleanup scope. A structural update inside one host cannot move a sibling host. A field layout can include an empty input with literal attributes and a final two-way binding. The compiler clones only the static layout. Each control gets a separate listener and state subscription on its clone. A slot on the last child uses a direct DOM property to avoid allocating a live child list. Controls with refs, events, dynamic attributes, a name or an unsupported type keep ordinary creation. Hot mode also uses ordinary control creation to preserve focus tracking. A single unadorned dynamic leaf still uses direct DOM creation.

The compiler expands small, pure local function components into their caller's JSX. A chain of static components can then share one cloned DOM structure. Only literal attributes and direct text reads are eligible. A 64-node budget limits expansion per definition. For private components that immediately copy a single property and whose call sites pass stable values, the compiler can pass that value directly. Setup still runs outside the parent observer. Dynamic maps and recursive calls keep their reactive boundaries. Modules that reference global `eval` skip both optimizations because static analysis cannot see all their component uses.

For a local component with no parameters, the compiler can omit a fresh empty props object when the component cannot observe it through `arguments`. For recursive components that project a single prop, test a member, return a simple leaf and map the children back to themselves, the compiler can remove the forwarding variable and move the list reader into a separate branch function. Leaf calls no longer need a closure over the input. The branch still reads the list while tracking. Child setup remains isolated. A custom map receives the original receiver and a fresh callback. These optimizations do not assume a particular depth, width or initial text value.

The standard client compiler also recognizes private function declarations and `const` arrows that destructure one prop. A single conditional expression may put the leaf on either side. For example, the compiler can pass `node` directly at every call site in this view.

```jsx
const Branch = ({ node }) =>
  node.children ? (
    <section>
      {node.children.map((child) => (
        <Branch node={child} />
      ))}
    </section>
  ) : (
    <b>{node.value}</b>
  )
```

The compiler also accepts a single local declaration such as `const { node } = props` or `const { node: item } = props` at the start of a private recursive view. It only removes the declaration when the parameter has no other reads and the entire guard, leaf and recursive call match. A default value, rest property, nested pattern, computed key or additional declarator keeps the ordinary component path. Server rendering, hydration, hot updates and custom runtimes also keep the original projection.

The same optimization covers repeated reads of one prop (`props.node.children` and `props.node.value`) in a branch-first guard, a leaf-first guard or a conditional expression. Both an expression callback and a block containing only a return are eligible. A private renderer using this syntax can look like this.

```jsx
function Branch(props) {
  if (props.node.children) {
    return (
      <section>
        {props.node.children.map((child) => {
          return <Branch node={child} />
        })}
      </section>
    )
  }
  return <b>{props.node.value}</b>
}
```

Hosts with static HTML attributes such as `class="branch"` or `data-kind="leaf"` can use the same recursive optimization. The compiler hoists a template and binds the projected model to a fresh clone. Dynamic attributes, event handlers, refs and form state keep the general rendering path. Only the standard production client transform combines these templates with direct recursive bindings.

Recursive views also recognize a length test such as `node.children?.length`, a comparison against a literal such as `node.children.length > 0`, and a discriminant such as `node.kind === "group"`. The compiler preserves the complete setup test and its original short-circuit behavior. An anonymous synchronous map callback with one parameter and a single return can forward that parameter to the same component. Keyed reordering still uses `For`.

For these verified views the compiler emits one shared branch reader. Simple leaf fields such as `item.title` also share a reader across the tree. Each binding still reads its own model with the original receiver, so accessors and reactive proxy fields keep tracking independently. A direct `.value` leaf keeps its specialized signal path. Computed keys and calls keep their own expression readers. The element helper passes the projected input directly to the binding. A branch can reuse the shared reader across updates without retaining its own closure. Each mounted branch tracks its own reads and cleanup tasks. A branch that reads no reactive dependencies releases both its input and its reader after setup. Ordinary expression readers still receive zero arguments. The component guard runs with tracking disabled and the list read runs while tracking. A getter may return different results on these two reads.

The generated code preserves the actual `map` call, including its result array. A custom method can return a different child shape. A sparse array can inherit entries or change length during iteration. Native array subclasses can customize result construction through `Symbol.species`. Preserving these behaviors also preserves the per-invocation callback. Use matching compiler and runtime builds for this optimization. Precompiled client code that uses the new reader argument requires a runtime that understands it.

The compiler must see all uses of the component and prove that each call supplies a stable argument. Exported components, default values, rest patterns, computed keys and callbacks that can escape this pattern keep their regular props. Server rendering, hydration, hot reload, debug builds and custom runtimes skip this additional specialization.

The scheduler batches writes in a microtask. Synchronous flushes in one turn reuse the scheduled drain. Calls to `nextTick()` share the pending promise, including the rejection when a queued job fails. Without a waiter, a failed asynchronous drain still produces a rejected promise. A direct `flushSync()` still reports errors synchronously. A queue with a single job pops it after processing. Reactions carry their queue positions directly. Effects, projected rows and ordinary expression readers reserve a slot during construction. Direct scalar text bindings and compiled recursive branches get a slot when they first enter the queue. Pending work is still cancelled by the owner on disposal. Standalone callbacks use weakly keyed entries so frozen functions remain untouched. Nested work runs in order and the existing cycle guard still applies. Use the optional [frame scheduler](frame.md) for explicit background work that can be split across animation frames.

## Component trees and forms

A binding returns its first render result directly to the caller. Small branches append DOM children directly when the insertion point is at the end. Insertion before an existing sibling still uses its anchor. Arrays with at least 32 children still use a fragment to limit repeated form-owner work. Later writes patch the existing text node or delimited region. Once a binding has a text node, it can test a scalar update directly without checking for region markers. The previous scalar comparison supplies a boolean hint about UTF-16 length. During a run of equal-length edits, the binding reads the live string directly. Otherwise it checks length first and skips the string read when the lengths differ. Neither path caches DOM nodes or strings across bindings. Both honor external edits and avoid duplicate writes. A separate region helper handles the transition from a text node to delimited siblings and any later structural updates.

If an expression reads no reactive dependencies on its first run, the runtime can insert the result, retain ownership of child cleanups and release the reader. For a nonreactive branch with fewer than 16 cleanup tasks in an array, the runtime takes a shallow copy to release spare array capacity. It avoids copying wide branches and preserves the indexed removal set. Ordinary expressions release their reader independently of projected list rows. A projected row always keeps its renderer so another object with the same key can update it. Scopes append cleanup tasks to an array. The most recently registered child can detach with a single pop. Removing a child out of order builds a `Set` for indexed removal. Cleanup runs in reverse registration order. When a callback is already registered, the scope wraps the duplicate so that both registrations survive the switch to a set. Stopping an effect releases its callback. An invalidated computation releases its old inputs and result before the next read. Disposal also clears the result when an external reference keeps the computed value alive. The root disposer and setup function use separate closures so keeping the disposer does not retain the entire view.

Two-way bindings on component-local `let` variables pass the signal directly. Other writable paths keep separate read and write functions. `FieldBinding` observes state, handles events and removes listeners on disposal. It derives the event type from the control and binding key at registration and teardown. Skipping redundant DOM writes preserves focus and selection. Each source stores up to two observers directly. An input and its validation message can share one signal without allocating a collection. A third concurrent observer promotes the group to a `Set` that is released when the last observer leaves. Notification captures both direct readers before calling either, since an invalidated computed can unsubscribe immediately. A direct binding checks the signal type without subscribing any enclosing effect. String inputs and checkboxes already display the value they send to a directly bound signal. The signal skips notifying that one control for the event. Numeric fields still receive the normalized value. Sibling controls, validation, external writes and preexisting queued work remain active. For dense forms, the [optional grid and inline layouts](form-grid.md) can reserve room for validation messages without changing how updates run.

[Deep reactivity](deep.md) ships separately in `@bingo/store`. Run `npm run bench:complex` to repeat the [complex workloads and long-running memory tests](complex-performance.md). Run `npm run test:retention` to check whether callback data can be collected while callers retain disposal handles.

## Lists

Each ordinary row owns its scope and data and creates an index signal on demand. For simple element rows, the compiler extracts shared readers and uses each row as its binding. Lists reuse nodes by key through a compact array or a `Map`. Sequential keys use an array sized to the initial list. During reconciliation, a temporary byte per previous position detects duplicate keys and identifies removed rows. Only an untouched old position reads as zero. New rows fall outside the old table. The runtime scans for stale entries only when the map of old and new keys is larger than the incoming list. A local signal edit can update a row without reading keys again. Initial mounts and refills insert rows directly. In an existing list, new rows use a negative position until the update commits. A failed pass finds these rows by scanning the map, so successful updates can omit a separate insertion log. Cleanup still visits all tentative rows when disposal throws. A two-row swap moves just those nodes. For more complex reorders, the longest increasing subsequence identifies rows that can stay in place. Single-node and multi-node rows follow the same reuse rules.

An update in the existing order scans the list. General reordering takes O(n log n) time in the worst case. Replacing the entire array still requires inspecting every key, even when only two rows move. Updating the individual signals of known rows bypasses list reconciliation.

## Reproducing the measurements

Run `npm run bench:browsers` for the [cross-browser report](browser-performance.md), which covers first mount, warm updates, foreground animation frame callbacks and memory. Run `npm run bench` for [list timing and memory on a mounted page](performance.md). The local quick test below uses offscreen DOM and measures a different interval.

- `npm run test:retention` uses forced collection and weak references in Node. It also keeps a hydrated list alive while removing its controls, holds disposed embed handles, and retains traced cells after releasing their listeners. These targeted checks complement browser memory measurements.
- `npm run bench:current` runs the five implementations with the full browser workloads. Use `npm run bench:frames:local` for an independent Firefox repeat with a sixth adapter for the archived baseline. Both commands verify the results in `test-results/browsers` and leave the published snapshots in place.
- `npm run bench:readers` measures 10,000 signals with one, two and three effects each. It uses the full core bundle in a fresh Node process with the JIT disabled. Samples cover retained heap after mounting and after one synchronous update per signal. Both phases force collection. These deltas exclude the DOM and the backing arrays.
- `npm run size` bundles all public core exports with esbuild as ES2022 ESM, with no external runtime dependencies, and measures the result at gzip level 9. The 4.5 KiB limit covers core, scheduling, reactivity, lists and asynchronous components. It excludes the compiler, Vite, router, store and playground.
- `npm run test:browser` uses Playwright to run the 1,000-row and 10,000-row tests against a production build. You can also run **Local quick test** on the performance page. Close busy applications and use the same hardware and browser for each version.
- The [test harness](../benchmarks/list.tsx) uses the same IDs and list structure for both implementations. After one warmup round, it alternates execution order over five measured rounds and reports the median for each operation. Outside the timed intervals, it checks row counts, text, node identity across the swap and the result of unmounting.
- `performance.now()` measures offscreen list creation, updating every tenth row, swapping the first and last rows and clearing the list. Bingo includes reactive allocation, synchronous flushing and cleanup. The native implementation manages DOM references directly. Results exclude layout, paint and user input latency. Times under 0.1 ms appear as a range.
- The playground uses `MutationObserver` to count browser-reported changes. The [development counter](debug.md) also shows named state writes and derived calculations. The mutation count excludes ordinary property writes and paint.

## Next steps

Automated checks enforce the runtime size budget. The initial goal for 10,000 rows was at most 1.3 times the native creation time. The local production build took 1.59 times as long with sequential numeric keys. The comparison now includes mounted pages and memory after garbage collection. Future work could examine string-key indexing and complex row mounting, then test sustained interaction and frame presentation on physical mobile devices. These benchmarks are independent of third-party framework rankings.
