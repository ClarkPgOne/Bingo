# BingoX 1.1.0-rc.3

This candidate is a local build for upgrade testing. The current public release is **1.0.0**. For the candidate, follow [npm packages](#npm-packages) or use the full [local archive](#local-archives). See the [migration guide](migration.md) before replacing a project's vendor packages.

## Highlights

- Keep context and dynamic tags live through aliases of defaulted props. Preserve focused editors during keyed moves and cancel nested mounts when their parent closes during setup.

- Reopen saved views, retain component refs across failed replacements and recover both setup and cleanup errors. See the [candidate changes](../CHANGELOG.md).
- Pass custom models, typed events and scoped slots between components. Expose only the child methods a parent needs. [Try the complete example](communication.md).
- Share state through nested providers with read-only views, explicit updates and [context tracing](communication-debug.md). Recover a client subtree with [ErrorBoundary](errors.md).
- Follow live destructured props by default. Select `reactiveProps: false` for the previous snapshot semantics. Same-control input handlers now see the committed value. An empty selection stays distinct from a missing field.
- The [1.1 API inventory](api.md) retains the 1.0 entries and adds `bingox/components` and `bingox/errors`. Remembered state, async actions, incremental aggregates, query helpers and smart controls remain [workspace experiments](interactive-state.md).

## Published version

BingoX 1.0.0 is available on npm as [bingox](https://www.npmjs.com/package/bingox/v/1.0.0) and [create-bingox](https://www.npmjs.com/package/create-bingox/v/1.0.0). The [v1.0.0 tag](https://github.com/ClarkPgOne/bingox/tree/v1.0.0) contains the source for both packages. The [GitHub release](https://github.com/ClarkPgOne/bingox/releases/tag/v1.0.0) includes both packages and their SHA-256 checksums. The project uses the MIT license.

## Create an app

Use Node.js 22.18 or newer. These commands pin the starter to version 1.0.0. Choose a new lowercase folder name.

```sh
npm create bingox@1.0.0 my-app
cd my-app
npm install
npm run dev
```

For the latest starter, run `npm create bingox@latest my-app` instead of the first command. Run `npm run build` in the generated app to check types and create `dist/`.

For an existing project that needs only the runtime, run `npm install bingox@1.0.0`. The generated app already has a local copy. See [Getting started](https://github.com/ClarkPgOne/bingox/blob/main/docs/getting-started.md) for both workflows.

### GitHub release assets

Download `create-bingox-1.0.0.tgz` from [BingoX v1.0.0](https://github.com/ClarkPgOne/bingox/releases/tag/v1.0.0). From the directory containing the file, run `npm exec --yes --package="$PWD/create-bingox-1.0.0.tgz" -- create-bingox my-app`, then enter `my-app` and run `npm install` and `npm run dev`. The tarball supplies the starter. Installing the generated app still needs its build dependencies from npm or a populated cache.

To use the runtime alone, download `bingox-1.0.0.tgz` and run `npm install ./bingox-1.0.0.tgz`. Download both packages and `SHA256SUMS` into the same directory to verify them with `shasum -a 256 -c SHA256SUMS`.

## Candidate builds

### Local archives

If you built the full delivery archive locally, run the following commands in the extracted delivery directory. The first command uses only the included tarball. Installing the generated app's build tools needs npm registry access or a populated cache.

```sh
npm exec --offline --yes --package="$PWD/packages/create-bingox-1.1.0-rc.3.tgz" -- create-bingox my-app
cd my-app
npm install
npm run dev
```

### Upgrading a starter project

The starter includes a versioned snapshot in `vendor/`. To upgrade, generate a fresh app alongside yours, compare configuration, update the vendor packages together and rerun your own tests. The starter resolves its runtime and companion packages locally.

### Building from source

From the Git checkout, install the pinned dependencies with `npx pnpm@11.25.0 install --frozen-lockfile` and use `npm run create:app -- ../my-app`. Run `npm run build:delivery` to create `dist/development/BingoX-1.1.0-rc.3.tar.gz` and its SHA-256 file. This command uses npm, tar and Python 3. It never publishes a package. To verify an archive on macOS, use `shasum -a 256 -c BingoX-1.1.0-rc.3.tar.gz.sha256` from the archive's directory.

## What changed

### npm packages

The registry build produces two self-contained packages. The `bingox` runtime includes its scheduler, reactivity and DOM bindings. The `create-bingox` starter carries the compiler, plugin, router and store in a local template. Both packages are built from the same runtime.

Run `npm run test:npm` to build both archives in `dist/development/npm/1.1.0-rc.3/`, verify their hashes and install them offline. In the checkout, run the following to create an app with this specific candidate.

```sh
npm exec --offline --yes --package="$PWD/dist/development/npm/1.1.0-rc.3/create-bingox-1.1.0-rc.3.tgz" -- create-bingox my-app
cd my-app
npm install
npm run build
```

Keep the four vendor packages together. For a runtime-only install, see [upgrading](migration.md). Run `npm run test:candidate` for the full [release checks](release-process.md). These commands never publish packages.

### Moving to the BingoX checkout

When moving an existing app from the earlier [Bingo checkout](https://github.com/ClarkPgOne/bingox/tree/5331c5941a7a6108bd65c54ee38a187017cebb8c), regenerate the starter and update the local dependencies and imports together. Import core APIs from `bingox` and use subpaths such as `bingox/forms` and `bingox/server`. The starter includes `@bingox/router`, `@bingox/store` and `@bingox/vite-plugin` in its local vendor directory. Keep these dependencies together so every component shares one reactive runtime.

Use `'use bingox'` in new components that opt into [automatic mode](automatic.md). Existing code may keep `'use bingo'` as a compatibility alias.

### Features in BingoX 1.0.0

- The JSX compiler specializes supported recursive views and shares readers across compatible branches. Keyed lists keep a row order cache after a successful update when using a key map. Fresh lists avoid the additional index.
- [Automatic mode](automatic.md) supports more local calculations and array expressions. [Hot updates](guide.md#5-hot-updates) can restore compatible keyed rows and uniquely identifiable nested instances.
- The [router](router.md) supports nested layouts, asynchronous guards and cancellation of superseded navigation.
- [Server rendering](server.md) accepts nested asynchronous children and offers opt-in interaction replay while a deferred view loads.
- [Performance checks](performance-checks.md) compare two production builds on the same runner. The playground benchmark verifies cart totals, inventory filtering and edits to a 1,000-field form.

## Measurements

The released 1.0.0 core measures 4,596 bytes with gzip level 9. The 1.1.0-rc.3 distribution core measures 4,566 bytes under the same settings. The private workspace, which also exposes preview helpers, measures 4,608 bytes. Use `npm run size` for the workspace core and `npm run pack:npm` for the distribution core. The archived results below cover an earlier Bingo build at [5331c59](https://github.com/ClarkPgOne/bingox/commit/5331c5941a7a6108bd65c54ee38a187017cebb8c). Its core measured 4,594 bytes, down from 5,086 bytes in [5bedd36](https://github.com/ClarkPgOne/bingox/commit/5bedd367a51e590fbac77981693be0eb95800608). Both current builds enforce a 4,608-byte gzip limit. The compiler and optional entry points are separate.

The [five-way browser comparison](../benchmarks/results/v1.1.0/report.md) covers native JS, Bingo, React, Vue and Solid on an Apple M2 Pro. Each cold mount uses a fresh document and measures time through DOM commit. The figures below use trimmed means of 11 trials. Script loading, layout and paint are outside the timer.

| 1,024-leaf tree | Native JS |    Bingo | Ratio |
| --------------- | --------: | -------: | ----: |
| Chrome          |  0.884 ms | 1.641 ms | 1.86× |
| Firefox         |  1.229 ms | 2.317 ms | 1.89× |
| WebKit          |  1.000 ms | 1.714 ms | 1.71× |

The 1.5× mount goal remains open on all three engines. WebKit clock resolution limits precision on short operations. Its plain 1,000-field form reached 44.8 animation callbacks per second with Bingo and 42.0 with native JS during continuous updates. These rates measure browser callbacks.

Run `npm run verify:v1.1` to check the archived results against the samples. Run `npm run bench:current` for a fresh local comparison. The [earlier Bingo report for 5bedd36](../benchmarks/results/v1.0.0/report.md) and its checks remain available for historical reference.

## Compatibility and limits

- The public 1.x application surface is the documented component, signal, form, routing, store and rendering APIs. Use matching versions of runtime, compiler, plugins and starter. Generated helper calls, internal classes, automatic inference and the DevTools protocol may evolve. Use explicit state and calculations for code that needs stable semantics.
- Ambiguous or duplicate sibling keys can prevent state restoration on hot edits. Await navigation when a guard can return a promise. Blocked history traversal may leave a duplicate entry.
- Streaming preserves document order. A pending section can delay later content. Interaction replay is opt-in and only covers supported events.
- Browser input tests synthesize composition events. Device keyboards, sustained device memory use and physical display delivery need [hardware validation](mobile.md). See the [roadmap](roadmap.md) for additional work.
