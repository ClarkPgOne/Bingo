# Architecture and performance

## What happens when you click a button

1. The Vite plugin runs Babel before TSX transformation. The compiler identifies mutable bindings and `derived` macros at the top level of each component. It rewrites reads and assignments by binding identity.
2. JSX elements compile to `element()` calls. Dynamic expressions run when read. Dynamic props use getters, while literals and stable function parameters pass through directly. The compiler hoists static subtrees into lazy module-level templates and clones them on mount.
3. Component setup creates real DOM nodes. Each dynamic text or attribute binding has its own subscription. Ordinary dynamic text uses one `Text` node. Structural content gets boundary markers as needed.
4. `count++` updates its signal. Computed values become stale immediately. The scheduler queues effects in a microtask and deduplicates them by function identity. A task that runs more than 100 times in one flush triggers an error.
5. Each binding reads the latest state and writes to `Text.data` only when the text changes. Switching branches, removing rows and unmounting the root clean up the corresponding subscriptions and event handlers.

For example, the compiler turns `let count = 0` into `let count = signal(0)` and the text expression `{count}` into the reader `() => count.value`. Select **Compiled** in the playground to see the Babel output. Vite strips any remaining type annotations later.

## First mount

A standard HTML element with no attributes and a single dynamic expression can accept a reader directly, avoiding a child array. If the expression reads `.value` on a previously declared `const` with a stable reference, the compiler can pass the object itself. When a plain signal initially holds a string or number, the runtime subscribes and creates the text node directly. A direct string update keeps its subscription and writes only when the current text differs. Other updates follow the general path and can switch to arrays, elements or empty content. Getters, computed values and mutable receivers retain normal dependency tracking. SVG, custom elements and scripts retain the general binding path.

If the root view returns one DOM node, the runtime can attach it directly to the host. Recursive component setup passes arguments to `untrack`, preserving cleanup ownership and avoiding a forwarding closure for each child.

## Static structure and dynamic content

The compiler collects ordinary HTML subtrees with literal attributes. A dynamic region can participate when it owns all children of its element. The compiler creates a single lazy template for the outermost eligible tree, then emits direct child paths to the empty hosts in each deep clone. Expressions run per instance, under that instance's cleanup scope. A structural update inside one host cannot move a sibling host. Elements with refs, handlers, form controls or dynamic attributes keep their normal binding logic. A single unadorned dynamic leaf still uses direct DOM creation.

The compiler expands small, pure local function components into their caller's JSX. A chain of static components can then share one cloned DOM structure. Only literal attributes and direct text reads are eligible. A 64-node budget limits expansion per definition. For private components that immediately copy a single property and whose call sites pass stable values, the compiler can pass that value directly. Setup still runs outside the parent observer. Dynamic maps and recursive calls keep their reactive boundaries. Modules that reference global `eval` skip both optimizations because static analysis cannot see all their component uses.

For a local component with no parameters, the compiler can omit a fresh empty props object when the component cannot observe it through `arguments`. For recursive components that project a single prop, test a member, return a simple leaf and map the children back to themselves, the compiler can remove the forwarding variable and share a child renderer. The branch still reads the list while tracking. Child setup remains isolated. A custom map receives the original receiver and a fresh callback. These optimizations do not assume a particular depth, width or initial text value.

The scheduler batches writes in a microtask. Synchronous flushes in one turn reuse the scheduled drain. Calls to `nextTick()` share the pending promise, including the rejection when a queued job fails. Without a waiter, a failed asynchronous drain still produces a rejected promise. A direct `flushSync()` still reports errors synchronously. A queue with a single job pops it after processing. Nested work runs in order and the existing cycle guard still applies. Use the optional [frame scheduler](frame.md) for explicit background work that can be split across animation frames.

## Component trees and forms

If an expression reads no reactive dependencies on its first run, the runtime can insert the result, retain ownership of child cleanups and release the reader. Compiled rows that refresh explicitly on key changes remain updatable. Small scopes keep a single task or a short array, switching to a `Set` as they grow. Cleanup runs in reverse registration order. When a callback is already registered, the scope wraps the duplicate so that both registrations survive the switch to a set. Stopping an effect releases its callback. An invalidated computation releases its old inputs and result before the next read. Disposal also clears the result when an external reference keeps the computed value alive. The root disposer and setup function use separate closures so keeping the disposer does not retain the entire view.

Two-way bindings on component-local `let` variables pass the signal directly. Other writable paths keep separate read and write functions. `FieldBinding` observes state, handles events and removes listeners on disposal. Skipping redundant DOM writes preserves focus and selection. An input and its validation message can use the two subscription slots stored directly on a signal. A direct binding checks the signal type without subscribing any enclosing effect. A string input already displays its new value, so the signal skips notifying that control during this write. Sibling controls, validation, external writes and preexisting queued work remain active.

[Deep reactivity](deep.md) ships separately in `@bingo/store`. Run `npm run bench:complex` to repeat the [complex workloads and long-running memory tests](complex-performance.md). Run `npm run test:retention` to check whether callback data can be collected while callers retain disposal handles.

## Lists

Each ordinary row owns its scope and data and creates an index signal on demand. For simple element rows, the compiler extracts shared readers and uses each row as its binding. Lists reuse nodes by key through a compact array or a `Map`. Per-update markers detect duplicate keys and identify removed rows. A two-row swap moves just those nodes. For more complex reorders, the longest increasing subsequence identifies rows that can stay in place. Single-node and multi-node rows follow the same reuse rules.

An update in the existing order scans the list. General reordering takes O(n log n) time in the worst case. Replacing the entire array still requires inspecting every key, even when only two rows move. Updating the individual signals of known rows bypasses list reconciliation.

## Reproducing the measurements

Run `npm run bench:browsers` for the [cross-browser report](browser-performance.md), which covers first mount, warm updates, foreground animation frame callbacks and memory. Run `npm run bench` for [list timing and memory on a mounted page](performance.md). The local quick test below uses offscreen DOM and measures a different interval.

- `npm run size` bundles all public core exports with esbuild as ES2022 ESM, with no external runtime dependencies, and measures the result at gzip level 9. The 5 KiB limit covers core, scheduling, reactivity, lists and asynchronous components. It excludes the compiler, Vite, router, store and playground.
- `npm run test:browser` uses Playwright to run the 1,000-row and 10,000-row tests against a production build. You can also run **Local quick test** on the performance page. Close busy applications and use the same hardware and browser for each version.
- The [test harness](../benchmarks/list.tsx) uses the same IDs and list structure for both implementations. After one warmup round, it alternates execution order over five measured rounds and reports the median for each operation. Outside the timed intervals, it checks row counts, text, node identity across the swap and the result of unmounting.
- `performance.now()` measures offscreen list creation, updating every tenth row, swapping the first and last rows and clearing the list. Bingo includes reactive allocation, synchronous flushing and cleanup. The native implementation manages DOM references directly. Results exclude layout, paint and user input latency. Times under 0.1 ms appear as a range.
- The playground log uses `MutationObserver`. It only shows DOM mutations the browser reports. It cannot capture every JavaScript property write, dependency read or internal calculation.

## Next steps

Automated checks enforce the runtime size budget. The initial goal for 10,000 rows was at most 1.3 times the native creation time. The local production build took 1.59 times as long with sequential numeric keys. The comparison now includes mounted pages and memory after garbage collection. Future work could examine string-key indexing and complex row mounting, then test sustained interaction and frame presentation on physical mobile devices. These benchmarks are independent of third-party framework rankings.
