# BingoX 1.2.0-rc.5

This **local release candidate** adds [interactive state](interactive-state.md) to the runtime, starter and offline distribution. The published [1.1.0 release](https://github.com/ClarkPgOne/bingox/releases/tag/v1.1.0) remains available on npm and GitHub. Use a matching candidate compiler and runtime to try the new features.

This revision keeps the rc.4 runtime and adds [same-build controls and paired timing reports](performance-checks.md). If you run the benchmarks, [rebuild the reference snapshot](migration.md#moving-from-rc4) before comparing results.

If upgrading from rc.3, [check when the editor starts observing input](migration.md#moving-from-rc3). If you used rc.1 or rc.2, [back up your drafts before upgrading](migration.md#moving-from-rc2). See the [changelog](../CHANGELOG.md) and the [physical keyboard checklist](mobile.md#device-checklist-for-the-release-candidate).

## Highlights

- Save a record with [`action`](interactive-state.md#run-an-action). Track pending state, retry failures and prevent an older request from replacing a newer result.
- Validate [money, numbers and custom inputs](interactive-state.md#input-bindings-and-query-parameters), defer model writes and keep search filters in the URL.
- [Recover drafts](interactive-state.md#restore-a-view) when returning to a view. Use separate account, record and schema identifiers.
- [Recompute totals](interactive-state.md#incremental-calculations) after row edits and group records by a selected key.

The [API reference](api.md) separates the candidate additions from the published 1.0 and 1.1 APIs. Read the [upgrade guide](migration.md) before replacing dependencies in an existing application.

## Create an app

Use Node.js 22.18 or newer and a new lowercase directory name. From a checkout of this candidate, install the locked workspace dependencies and create an app alongside the repository.

```sh
npx pnpm@11.25.0 install --frozen-lockfile
npm run create:app -- ../my-app
cd ../my-app
npm install
npm run dev
```

Replace `src/main.tsx` with the [order example](interactive-state.md#edit-an-order) to try all four features. Run `npm run build` in the app to type-check and bundle it. To test the exact packaged CLI and runtime, run `npm run test:npm` in the checkout and switch to `dist/development/npm/1.2.0-rc.5/`. On macOS, verify `shasum -a 256 -c SHA256SUMS` there.

- **New app.** From the parent directory of your new project, run `npm exec --offline --yes --package=/absolute/path/to/create-bingox-1.2.0-rc.5.tgz -- create-bingox sample-app` with the full archive path. Then install dependencies and start Vite inside `sample-app`.
- **Runtime only.** From an existing project, install the archive with `npm install /absolute/path/to/bingox-1.2.0-rc.5.tgz`. A generated app already contains its own runtime.

### Published 1.1.0 packages

Use `npm create bingox@1.1.0 my-app` for the [published starter](https://www.npmjs.com/package/create-bingox/v/1.1.0) or `npm install bingox@1.1.0` for the [published runtime](https://www.npmjs.com/package/bingox/v/1.1.0). The [getting started guide](getting-started.md) walks through the starter. These commands install the current stable release.

### GitHub release assets

The [v1.1.0 tag](https://github.com/ClarkPgOne/bingox/tree/v1.1.0) identifies the MIT-licensed source. Download `bingox-1.1.0.tgz`, `create-bingox-1.1.0.tgz` and `SHA256SUMS` from [BingoX v1.1.0](https://github.com/ClarkPgOne/bingox/releases/tag/v1.1.0) into the same directory. On macOS, run `shasum -a 256 -c SHA256SUMS` there to verify both packages.

To create an app from the starter archive, run `npm exec --offline --yes --package="$PWD/create-bingox-1.1.0.tgz" -- create-bingox my-app`. Then enter `my-app` and run `npm install` and `npm run dev`. For the standalone runtime, run `npm install ./bingox-1.1.0.tgz` from a project containing that file.

## Full distribution

### Local archives

From the extracted `BingoX-1.2.0-rc.5` directory, use the included starter to create an app. The starter can run offline with an empty npm cache. Installing the build tools requires registry access or a populated cache.

```sh
npm exec --offline --yes --package="$PWD/packages/create-bingox-1.2.0-rc.5.tgz" -- create-bingox my-app
cd my-app
npm install
npm run dev
```

### Upgrading a starter project

The starter includes a versioned snapshot in `vendor/`. Generate a fresh app alongside yours, compare configuration and update the core, router, store and Vite plugin together. Refresh the lockfile and run your application tests.

### Building from source

From the Git checkout, install the pinned dependencies with `npx pnpm@11.25.0 install --frozen-lockfile` and use `npm run create:app -- ../my-app`. Run `npm run build:delivery` to create `dist/development/BingoX-1.2.0-rc.5.tar.gz` and its SHA-256 file. This command uses npm, tar and Python 3. It never publishes a package. To verify the archive on macOS, use `shasum -a 256 -c BingoX-1.2.0-rc.5.tar.gz.sha256` from the archive's directory.

### npm packages

The registry build produces two self-contained packages. The `bingox` runtime includes its scheduler, reactivity and DOM bindings. The `create-bingox` starter carries the same runtime, compiler, plugin, router and store in a local template.

Run `npm run test:npm` to build both archives in `dist/development/npm/1.2.0-rc.5/`, verify their hashes and install them offline. Run `npm run test:candidate` for the full [release checks](release-process.md). These commands never publish packages.

## Earlier releases

### Features in BingoX 1.1.0

The [1.1.0 release](https://github.com/ClarkPgOne/bingox/releases/tag/v1.1.0) added typed [component communication](communication.md), [context tracing](communication-debug.md) and [client error boundaries](errors.md). Eligible destructured props follow parent updates by default from 1.1 onward.

### Moving to the BingoX checkout

When moving an existing app from the earlier [Bingo checkout](https://github.com/ClarkPgOne/bingox/tree/5331c5941a7a6108bd65c54ee38a187017cebb8c), regenerate the starter and update the local dependencies and imports together. Import core APIs from `bingox` and use subpaths such as `bingox/forms` and `bingox/server`. The starter includes `@bingox/router`, `@bingox/store` and `@bingox/vite-plugin` in its local vendor directory. Keep these dependencies together so every component shares one reactive runtime.

Use `'use bingox'` in new components that opt into [automatic mode](automatic.md). Existing code may keep `'use bingo'` as a compatibility alias.

### Features in BingoX 1.0.0

The [1.0.0 release](https://github.com/ClarkPgOne/bingox/releases/tag/v1.0.0) and [1.1.0 release](https://github.com/ClarkPgOne/bingox/releases/tag/v1.1.0) provide the two [upgrade and rollback baselines](migration.md#what-the-upgrade-test-covers).

- The JSX compiler specializes supported recursive views and shares readers across compatible branches. Keyed lists keep a row order cache after a successful update when using a key map. Fresh lists avoid the additional index.
- [Automatic mode](automatic.md) supports more local calculations and array expressions. [Hot updates](guide.md#5-hot-updates) can restore compatible keyed rows and uniquely identifiable nested instances.
- The [router](router.md) supports nested layouts, asynchronous guards and cancellation of superseded navigation.
- [Server rendering](server.md) accepts nested asynchronous children and offers opt-in interaction replay while a deferred view loads.
- [Performance checks](performance-checks.md) compare two production builds on the same runner. The playground benchmark verifies cart totals, inventory filtering and edits to a 1,000-field form.

## Measurements

Use `npm run size` for the workspace core and `npm run pack:npm` for the isolated distribution core. Both check the full root entry against a 4,608-byte budget at gzip level 9. The compiler and optional entries are separate. The published 1.1.0 and 1.0.0 distribution cores measured 4,566 and 4,596 bytes respectively. See [performance checks](performance-checks.md) for the method and historical comparisons.

The archived results below cover an earlier Bingo build at [5331c59](https://github.com/ClarkPgOne/bingox/commit/5331c5941a7a6108bd65c54ee38a187017cebb8c). Its core measured 4,594 bytes, down from 5,086 bytes in [5bedd36](https://github.com/ClarkPgOne/bingox/commit/5bedd367a51e590fbac77981693be0eb95800608).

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
