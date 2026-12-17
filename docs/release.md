# BingoX 1.1.0

BingoX 1.1.0 adds typed component communication and client error boundaries. **Eligible destructured props now stay live by default.** If your app relies on setup snapshots, see the [upgrade guide](migration.md) before updating your compiler.

## Highlights

- Pass custom models, typed events and scoped slots between components. Expose only the child methods a parent needs. [Try the complete example](communication.md).
- Share state through nested providers with read-only views, explicit updates and [context tracing](communication-debug.md). Context values and dynamic tags stay live through aliases of props with defaults.
- Use [ErrorBoundary](errors.md) to recover a client subtree. Failed replacements restore component refs, and setup errors remain visible even if cleanup fails.
- Keep the active editor and its selection when reordering keyed rows. Nested mounts stop when a parent closes during setup.
- Read the committed model in a control's own JSX event handler. An explicitly selected empty option stays distinct from a missing field.

The [API reference](api.md) lists the new `bingox/components` and `bingox/errors` entries alongside the existing 1.0.0 exports. See the [changelog](../CHANGELOG.md) for the full list of changes.

## Create an app

Use Node.js 22.18 or newer with npm. Choose a new lowercase folder name. The first command runs [create-bingox 1.1.0](https://www.npmjs.com/package/create-bingox/v/1.1.0).

```sh
npm create bingox@1.1.0 my-app
cd my-app
npm install
npm run dev
```

To follow the latest starter release, use `npm create bingox@latest my-app` for the first command. Run `npm run build` in the generated app to check types and create `dist/`. For a walkthrough, see [Getting started](getting-started.md).

For an existing JavaScript or TypeScript project that needs only the [bingox runtime](https://www.npmjs.com/package/bingox/v/1.1.0), run the following command. The starter already includes its own runtime.

```sh
npm install bingox@1.1.0
```

### GitHub release assets

The [v1.1.0 tag](https://github.com/ClarkPgOne/bingox/tree/v1.1.0) identifies the MIT-licensed source. Download `bingox-1.1.0.tgz`, `create-bingox-1.1.0.tgz` and `SHA256SUMS` from [BingoX v1.1.0](https://github.com/ClarkPgOne/bingox/releases/tag/v1.1.0) into the same directory. On macOS, run `shasum -a 256 -c SHA256SUMS` there to verify both packages.

To create an app from the starter archive, run `npm exec --offline --yes --package="$PWD/create-bingox-1.1.0.tgz" -- create-bingox my-app`. Then enter `my-app` and run `npm install` and `npm run dev`. For the standalone runtime, run `npm install ./bingox-1.1.0.tgz` from a project containing that file.

## Full distribution

### Local archives

From the extracted `BingoX-1.1.0` directory, use the included starter to create an app. The starter can run offline with an empty npm cache. Installing the build tools requires registry access or a populated cache.

```sh
npm exec --offline --yes --package="$PWD/packages/create-bingox-1.1.0.tgz" -- create-bingox my-app
cd my-app
npm install
npm run dev
```

### Upgrading a starter project

The starter includes a versioned snapshot in `vendor/`. Generate a fresh app alongside yours, compare configuration and update the core, router, store and Vite plugin together. Refresh the lockfile and run your application tests.

### Building from source

From the Git checkout, install the pinned dependencies with `npx pnpm@11.25.0 install --frozen-lockfile` and use `npm run create:app -- ../my-app`. Run `npm run build:delivery` to create `dist/development/BingoX-1.1.0.tar.gz` and its SHA-256 file. This command uses npm, tar and Python 3. It never publishes a package. To verify the archive on macOS, use `shasum -a 256 -c BingoX-1.1.0.tar.gz.sha256` from the archive's directory.

### npm packages

The registry build produces two self-contained packages. The `bingox` runtime includes its scheduler, reactivity and DOM bindings. The `create-bingox` starter carries the same runtime, compiler, plugin, router and store in a local template.

Run `npm run test:npm` to build both archives in `dist/development/npm/1.1.0/`, verify their hashes and install them offline. Run `npm run test:candidate` for the full [release checks](release-process.md). These commands never publish packages.

## Earlier releases

### Moving to the BingoX checkout

When moving an existing app from the earlier [Bingo checkout](https://github.com/ClarkPgOne/bingox/tree/5331c5941a7a6108bd65c54ee38a187017cebb8c), regenerate the starter and update the local dependencies and imports together. Import core APIs from `bingox` and use subpaths such as `bingox/forms` and `bingox/server`. The starter includes `@bingox/router`, `@bingox/store` and `@bingox/vite-plugin` in its local vendor directory. Keep these dependencies together so every component shares one reactive runtime.

Use `'use bingox'` in new components that opt into [automatic mode](automatic.md). Existing code may keep `'use bingo'` as a compatibility alias.

### Features in BingoX 1.0.0

The [1.0.0 release](https://github.com/ClarkPgOne/bingox/releases/tag/v1.0.0) contains the original runtime and starter archives used as the [upgrade baseline](migration.md#what-the-upgrade-test-covers).

- The JSX compiler specializes supported recursive views and shares readers across compatible branches. Keyed lists keep a row order cache after a successful update when using a key map. Fresh lists avoid the additional index.
- [Automatic mode](automatic.md) supports more local calculations and array expressions. [Hot updates](guide.md#5-hot-updates) can restore compatible keyed rows and uniquely identifiable nested instances.
- The [router](router.md) supports nested layouts, asynchronous guards and cancellation of superseded navigation.
- [Server rendering](server.md) accepts nested asynchronous children and offers opt-in interaction replay while a deferred view loads.
- [Performance checks](performance-checks.md) compare two production builds on the same runner. The playground benchmark verifies cart totals, inventory filtering and edits to a 1,000-field form.

## Measurements

At gzip level 9, the 1.1.0 distribution core measures 4,566 bytes. The 1.0.0 core measured 4,596 bytes. The private workspace build measures 4,608 bytes. Use `npm run size` for the workspace core and `npm run pack:npm` for the distribution core. Both builds enforce a 4,608-byte gzip limit. The compiler and optional entry points are separate.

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
