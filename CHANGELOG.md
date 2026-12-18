# Changelog

## BingoX 1.2.0-rc.5

This candidate improves [performance checks](docs/performance-checks.md) and reporting. The framework implementation is unchanged from rc.4. The published runtime and starter remain at 1.1.0.

- List measurements now time 205 endpoint swaps or 120 label updates per batch. Cold tree mounts still run once per fresh document.
- Every comparison includes an independent control that measures the baseline twice. Reports show medians, paired differences, means and warnings when these estimates disagree or the controls drift.
- CI keeps the existing regression thresholds and saves both the raw JSON and a Markdown summary. [Rebuild older snapshots](docs/performance-checks.md#compare-production-builds) with the updated fixtures before comparing revisions.
- The [physical keyboard checklist](docs/mobile.md#device-checklist-for-the-release-candidate) remains open for Android and iOS.

## BingoX 1.2.0-rc.4

This candidate fixes text composition across deferred hydration and prevents stale order submissions. The published runtime and starter remain at 1.1.0.

- [Deferred editors](docs/migration.md#moving-from-rc3) keep unfinished text out of the model while a module loads. Start the island observer before editing begins. Ordinary edits still survive hydration.
- [Committed fields](docs/forms.md) recover on refocus when a keyboard closes without ending composition. Smart inputs continue to guard submission when their form owner changes or the form moves into another DOM tree.
- The [order editor](docs/interactive-state.md#edit-an-order) rejects a submit from the previous form immediately after an account or order switch.
- Automated browser checks cover input during deferred activation. The [physical keyboard checklist](docs/mobile.md#device-checklist-for-the-release-candidate) remains open on Android and iOS.

## BingoX 1.2.0-rc.3

This candidate fixes form submission during composition and isolates drafts for modules outside the Vite root. The published runtime and starter remain at 1.1.0.

- [Smart inputs](docs/interactive-state.md#input-bindings-and-query-parameters) block the form's save handler during text composition. A trailing input after blur no longer invalidates a formatted amount. Refocusing after an interrupted composition restores the last committed value.
- The Vite plugin separates generated field identifiers for external files from project-local ones. [Back up preview drafts](docs/migration.md#moving-from-rc2) before switching builds.
- The [upgrade guide](docs/migration.md) and tests now cover restoring 1.0.0 and 1.1.0 application revisions in both npm install modes. The candidate site links to the matching development examples.
- Automated [keyboard checks](docs/mobile.md#input-method-regression-tests) cover direct mount and hydration. Physical Android and iOS keyboard verification remains pending.

## BingoX 1.2.0-rc.2

This candidate fixes state restoration and cleanup in the [interactive modules](docs/interactive-state.md). The published npm packages remain at 1.1.0.

- Reading a returned thenable no longer subscribes an action to unrelated reactive state. Failed aggregate replacements release obsolete rows and recover when the input becomes readable again.
- Draft recovery respects later storage changes and avoids duplicate identifiers for same-named fields in sibling modules. Nested identities grow linearly. [Save important preview drafts before upgrading](docs/migration.md#moving-from-rc1).
- Disposing a router cancels pending query guards and rolls back provisional edits without replacing a newer location. `queryParam.cell` now accepts values of the initial primitive type.
- The offline bundle uses deterministic archive metadata and fails the build when a staged directory cannot be read.

## BingoX 1.2.0-rc.1

This local candidate includes the runtime, matching compiler, starter, TypeScript declarations and offline packages. The published npm packages remain at 1.1.0. See the [candidate setup](docs/release.md#create-an-app) and [upgrade guide](docs/migration.md).

- [Async actions](docs/interactive-state.md#run-an-action) support cancellation, retries and four concurrency policies. Use `this.isCurrent()` to guard manual writes after awaiting work.
- [Smart inputs](docs/interactive-state.md#input-bindings-and-query-parameters) support currency, numbers, custom codecs and delayed writes. Query-backed fields respect browser traversal and rejected navigation.
- [Draft recovery](docs/interactive-state.md#restore-a-view) scopes saved values to accounts, records and schema versions. Restore form fields and scroll position when a view returns.
- [Incremental aggregates](docs/interactive-state.md#incremental-calculations) track selected fields for totals, averages, counts and groups. Ordered addition preserves rounding for fractional values.
- The three-engine upgrade checks cover published 1.0.0 and 1.1.0 runtimes and starters with linked and copied local dependencies. Benchmark checks use pinned browsers.

## [BingoX 1.1.0](https://github.com/ClarkPgOne/bingox/releases/tag/v1.1.0)

Create a new app with `npm create bingox@1.1.0 my-app` or add the standalone runtime with `npm install bingox@1.1.0`. For an existing starter app, [upgrade all four vendor packages together](docs/migration.md). All 1.0.0 entry points remain available.

### Component communication

- Use [custom two-way bindings](docs/communication.md#models-and-events), typed events, component refs, exposed methods and named slots with `bingox/components`.
- Share state through nested providers with `createContext`. Descendants read plain records and arrays through a read-only view. Providers can accept update requests by supplying a callback. Use [`traceContext`](docs/communication-debug.md) to see which provider a component uses.
- Import [`ErrorBoundary`](docs/errors.md) from `bingox/errors` to isolate a failed client view and let the user retry it. Computed values can recover after a handled error.
- Switch JSX component tags when a prop, context value, signal or reactive record changes. Conditional branches can reopen a saved dynamic view.

### Changes to review when upgrading

- [Simple prop destructuring](docs/communication.md#live-props-and-defaults) now follows parent updates, including aliases and literal defaults. Assign `const initial = props.title` during setup for a snapshot. Set `reactiveProps: false` in the Vite plugin to keep 1.0 behavior while migrating.
- The compiler rejects two-way writes to read-only props and their aliases. Writable signal fields remain editable through `.value`.
- Form bindings commit before JSX event handlers on the same control run, regardless of attribute order. A selected empty option submits an empty string. Single selects stay in sync when options arrive asynchronously.

### Rendering and cleanup

- Keep focus and text selection when reordering keyed rows, including rows with multiple DOM nodes. Reuse unchanged rows on the first swap in a list backed by a `Map`.
- Restore the previous component ref if a keyed replacement fails during setup. Keep the new ref after a successful replacement, even when two instances expose the same handle.
- Stop nested mounts and list construction if the parent unmounts during setup. Release partial rows, late subscriptions and pending lazy consumers. Preserve both the setup error and any error raised during cleanup.
- Release error handlers with their branch and speed up disposal of individual effects in creation order.

### Tooling and verification

- Inspect event, slot, model, context and exposed method usage with the [compiler’s communication metadata](docs/diagnostics.md#communication-metadata).
- Check the [packaged API](docs/api.md) against the 1.0.0 consumer and verify starter upgrades with both linked and copied dependencies. The [application checks](docs/application-checks.md) exercise navigation, cleanup, concurrent orders and receipt retries in three browser engines.

## [BingoX 1.0.0](https://github.com/ClarkPgOne/bingox/releases/tag/v1.0.0)

BingoX 1.0.0 is the first stable release under the new version scheme. It includes a TypeScript UI runtime, a JSX compiler and a Vite starter. Use Node.js 22.18 or newer.

### Highlights

- Write component state with `let` or use explicit signals. The compiler generates targeted DOM updates.
- Render keyed lists and recursive views, bind forms and preserve compatible state during hot updates.
- Build nested routes with asynchronous guards and render asynchronous components on the server with opt-in event replay.
- Use `bingox` for the runtime or `create-bingox` for a project with the compiler, router, store and Vite plugin.

### Create an app

Create a TypeScript app with the [npm starter](https://www.npmjs.com/package/create-bingox/v/1.0.0).

```sh
npm create bingox@1.0.0 my-app
cd my-app
npm install
npm run dev
```

Use `npm install bingox@1.0.0` for the [standalone runtime](https://www.npmjs.com/package/bingox/v/1.0.0). The [release guide](https://github.com/ClarkPgOne/bingox/blob/v1.0.0/docs/release.md#github-release-assets) also covers installing and verifying the GitHub downloads.

### Earlier checkouts

The `v1.0.0` tag now points to BingoX. If your local copy still points to the earlier Bingo build at `5bedd36`, use a fresh checkout. Replace `@bingo/core` imports with `bingox` and regenerate the starter to keep the bundled packages in sync.

See the [release guide](https://github.com/ClarkPgOne/bingox/blob/v1.0.0/docs/release.md) for compatibility notes, performance measurements and known limits.
