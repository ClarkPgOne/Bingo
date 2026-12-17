# Changelog

## 1.1.0-rc.3 (local candidate)

- Follow aliases of defaulted component parameters in context providers and dynamic tags. Reject direct and aliased two-way writes to those props.
- Prevent a nested mount from committing after its parent is disposed during setup. Release late cleanup registrations and subscriptions.
- Speed up stopping individual effects in creation order. Dispose a shared root to stop the entire group in one pass.
- Keep the active input and its selection attached when reordering keyed client rows, including multi-node rows.
- Preserve explicit empty debug labels. Require the full changelog version to match the build, including the candidate suffix.

## 1.1.0-rc.2 (local candidate)

- Reopen saved dynamic views after a conditional branch hides them. Keep imperative DOM insertion working and stop nested rendering when a parent unmounts.
- Keep context values and dynamic component tags live through constant aliases of props. Reject two-way bindings to read-only prop aliases while allowing writable signal fields.
- Restore component refs after a failed keyed replacement. Keep the current assignment when two instances expose the same handle.
- Preserve both the original setup error and any rollback error. Add coverage for these cases, including hydration and both prop modes.

## 1.1.0-rc.1 (local candidate)

- Allow writable signal fields in destructured props in both compiler modes. Keep direct prop assignments read-only. Restore native DOM insertion for dynamic component tags.
- Track context values through namespace imports, type assertions and constant aliases. Preserve the new callback ref when a keyed editor replaces its predecessor.
- Stop list construction and dynamic DOM insertion when user code synchronously unmounts the parent. Release every partially created row.
- Verify the 1.0.0 upgrade for both linked and copied vendor packages, including lockfile versions. Compare every starter file across channels and build the site in a fresh directory.
- Recheck transient GC observations on the same objects and test the detector with deliberately retained proxies. Enforce a 4,608-byte gzip limit on both core builds.
- Test two concurrent checkouts and recovery after a lost receipt in three browser engines with a local HTTP service and SQLite.

## 1.1.0-rc.0 (local candidate)

- [Upgrade from 1.0.0](docs/migration.md) with a choice of live props or `reactiveProps: false` for setup snapshots. Keep all existing entry points.
- Check both npm archives against the [API reference](docs/api.md), the original published starter and a [multi-page warehouse workload](docs/application-checks.md). Exclude 1.2 preview code from the distribution.

- Release error handlers on branch disposal so surviving detached effects report later failures to their caller.
- Follow component tags from imported contexts, signals and reactive records. Diagnose read-only context bindings through destructuring and optional reads.
- Submit explicitly selected empty values and commit form bindings before same-control JSX handlers regardless of attribute order.
- Keep the full core within 4.5 KiB gzip. Map-backed lists cache the initial display order so the first swap can reuse unchanged rows.
- Recover computed values after a handled error and isolate failing client views with `ErrorBoundary` from `bingox/errors`.
- Keep a provider's own nested fields writable after a context update. Inspect provider and consumer relationships with `traceContext`.
- Switch mutable JSX component tags, keep adjacent destructured props live and preserve the receiver of standalone function calls.
- Diagnose known read-only bindings before input, keep single selects synchronized with asynchronous options and release disposed lazy consumers before their import settles.
- Inspect component communication sites with the compiler. Verify the development branch in CI and keep local package builds in `dist/development/`.
- Share local state with `Context.provide()` and `Context.use()`. Consumers read plain data through a read-only view. Providers can grant updates with `Context.useSetter()` and an explicit update callback.
- Use [component communication](docs/communication.md) for custom two-way bindings, typed events, nested providers, component refs, public methods and scoped named slots.
- Simple prop destructuring now stays live, including aliases and literal defaults. To capture a snapshot, assign a prop directly during setup.
- Try **Props** in the playground or create an app with the local starter. The registry packages still contain 1.0.0.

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

Use `npm install bingox@1.0.0` for the [standalone runtime](https://www.npmjs.com/package/bingox/v/1.0.0). The [release guide](docs/release.md#github-release-assets) also covers installing and verifying the GitHub downloads.

### Earlier checkouts

The `v1.0.0` tag now points to BingoX. If your local copy still points to the earlier Bingo build at `5bedd36`, use a fresh checkout. Replace `@bingo/core` imports with `bingox` and regenerate the starter to keep the bundled packages in sync.

See the [release guide](https://github.com/ClarkPgOne/bingox/blob/v1.0.0/docs/release.md) for compatibility notes, performance measurements and known limits.
