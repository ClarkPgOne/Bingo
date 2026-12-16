# Bingo 1.1.0

Released as a source distribution and locally installable archives on December 16, 2026. The GitHub repository contains the build scripts, tests and benchmark fixtures. The archives carry the MIT license. No public npm registry installation is required to generate an app.

## Create an app

Use Node.js 22.18 or later. In the extracted delivery directory, run the following commands in a shell such as zsh or bash. The first command uses only the included tarball. Installing the generated app's build tools needs npm registry access or a populated cache.

```sh
npm exec --offline --yes --package="$PWD/packages/create-bingo-1.1.0.tgz" -- create-bingo my-app
cd my-app
npm install
npm run dev
```

To make a production build, run `npm run build` in the generated app. The starter includes a versioned snapshot in `vendor/`. To upgrade, generate a fresh app alongside yours, compare configuration, update the vendor packages together and rerun your own tests. Each standalone library tarball declares exact sibling versions. Use the starter to avoid resolving internal packages against a public registry.

From the Git checkout, install the pinned dependencies with `npx pnpm@11.25.0 install --frozen-lockfile` and use `npm run create:app -- ../my-app`. Run `npm run build:delivery` to create `dist/Bingo-1.1.0.tar.gz` and its SHA-256 file. This command uses npm, tar and Python 3. It never publishes a package. To verify an archive on macOS, use `shasum -a 256 -c Bingo-1.1.0.tar.gz.sha256` from the archive's directory.

## What changed

- The JSX compiler specializes supported recursive views and shares readers across compatible branches. Keyed lists keep a row order cache after a successful update when using a key map. Fresh lists avoid the additional index.
- [Automatic mode](automatic.md) supports more local calculations and array expressions. [Hot updates](guide.md#5-hot-updates) can restore compatible keyed rows and uniquely identifiable nested instances.
- The [router](router.md) supports nested layouts, asynchronous guards and cancellation of superseded navigation.
- [Server rendering](server.md) accepts nested asynchronous children and offers opt-in interaction replay while a deferred view loads.
- [Performance checks](performance-checks.md) compare two production builds on the same runner. The playground benchmark verifies cart totals, inventory filtering and edits to a 1,000-field form.

## Measurements

The full core measures 4,594 bytes with gzip level 9, down from 5,086 bytes in 1.0.0. The review target is 4,608 bytes and the hard limit is 5,120 bytes. The compiler and optional entry points are separate.

The [five-way browser comparison](../benchmarks/results/v1.1.0/report.md) covers native JS, Bingo, React, Vue and Solid on an Apple M2 Pro. Each cold mount uses a fresh document and measures time through DOM commit. The figures below use trimmed means of 11 trials. Script loading, layout and paint are outside the timer.

| 1,024-leaf tree | Native JS | Bingo | Ratio |
| --- | ---: | ---: | ---: |
| Chrome | 0.884 ms | 1.641 ms | 1.86× |
| Firefox | 1.229 ms | 2.317 ms | 1.89× |
| WebKit | 1.000 ms | 1.714 ms | 1.71× |

The 1.5× mount goal remains open on all three engines. WebKit clock resolution limits precision on short operations. Its plain 1,000-field form reached 44.8 animation callbacks per second with Bingo and 42.0 with native JS during continuous updates. These rates measure browser callbacks.

Run `npm run verify:v1.1` to check the archived results against the samples. Run `npm run bench:current` for a fresh local comparison. The [1.0.0 report](../benchmarks/results/v1.0.0/report.md) and its checks remain available for historical reference.

## Compatibility and limits

- The public 1.x application surface is the documented component, signal, form, routing, store and rendering APIs. Use matching versions of runtime, compiler, plugins and starter. Generated helper calls, internal classes, automatic inference and the DevTools protocol may evolve. Use explicit state and calculations for code that needs stable semantics.
- Ambiguous or duplicate sibling keys can prevent state restoration on hot edits. Await navigation when a guard can return a promise. Blocked history traversal may leave a duplicate entry.
- Streaming preserves document order. A pending section can delay later content. Interaction replay is opt-in and only covers supported events.
- Browser input tests synthesize composition events. Device keyboards, sustained device memory use and physical display delivery need [hardware validation](mobile.md). See the [roadmap](roadmap.md) for additional work.
