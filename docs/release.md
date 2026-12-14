# Bingo 1.0.0

Released as a source distribution and locally installable archives on December 14, 2026. The GitHub repository contains the build scripts, tests and benchmark fixtures. The archives carry the MIT license. No public npm registry installation is required to generate an app.

## Create an app

Use Node.js 22.18 or later. In the extracted delivery directory, run the following commands in a shell such as zsh or bash. The first command uses only the included tarball. Installing the generated app's build tools needs npm registry access or a populated cache.

```sh
npm exec --offline --yes --package="$PWD/packages/create-bingo-1.0.0.tgz" -- create-bingo my-app
cd my-app
npm install
npm run dev
```

To make a production build, run `npm run build` in the generated app. The starter includes a versioned snapshot in `vendor/`. To upgrade, generate a fresh app alongside yours, compare configuration, update the vendor packages together and rerun your own tests. Each standalone library tarball declares exact sibling versions. Use the starter to avoid resolving internal packages against a public registry.

From the Git checkout, install the pinned dependencies with `npx pnpm@11.25.0 install --frozen-lockfile` and use `npm run create:app -- ../my-app`. Run `npm run build:delivery` to create `dist/Bingo-1.0.0.tar.gz` and its SHA-256 file. This command uses npm, tar and Python 3. It never publishes a package. To verify an archive on macOS, use `shasum -a 256 -c Bingo-1.0.0.tar.gz.sha256` from the archive's directory.

## What changed

- The cleanup scope keeps registrations in order and allocates a lookup set only when a large group first loses a child individually. Duplicate callbacks and reverse cleanup order survive that transition.
- [Automatic mode](automatic.md) tracks supported map and filter chains, simple predicates and reductions. Pass an existing TypeScript program to [describeComponents](diagnostics.md) to resolve imported and inherited prop types.
- [Form bindings](forms.md) include `bind:values` for multiple selection and `bind:committed` for composed text. The extra browser code loads through a separate entry.
- [Hot updates](guide.md#5-hot-updates) preserve compatible literal-keyed direct conditional components. A disposed branch gives up its draft.
- The [router](router.md) adds History API navigation, base paths, synchronous guards, redirects and a request matcher. Hash routing remains the default.
- [Server rendering](server.md) supports ordered deferred sections with cancellation, server-rendered form state and hydration. [Static generation](static.md) builds the product example into three linked pages.
- A [documentation site](site.md) bundles the guides and playground. The installer includes a portable local app. Use [DevTools](devtools.md) in Chromium to inspect connected roots and [VS Code snippets](editor.md) to insert examples.

## Measurements

The core measures 5,086 bytes with gzip level 9. The limit is 5,120 bytes. Optional packages and subpaths are measured separately from the main entry. The following runs used an Apple M2 Pro. Lower DOM commit times are better.

| Workload | Browser | Native JS | Bingo | Ratio | Goal |
| --- | --- | ---: | ---: | ---: | ---: |
| 10,000 sequential rows | Chrome | 2.950 ms | 3.950 ms | 1.34× | ≤1.30× |
| 1,024-leaf tree | Chrome | 0.8325 ms | 1.610 ms | 1.93× | ≤1.50× |
| 1,024-leaf tree | Firefox | 1.230 ms | 2.420 ms | 1.97× | ≤1.50× |
| 1,024-leaf tree | WebKit | 1.000 ms | 2.000 ms | 2.00× | ≤1.50× |

All four timing targets remain open. These measure DOM commits before layout and paint. The row comparison used 11 measured rounds after four warmups. The tree comparison used 270 new documents, rotating the order of native JavaScript, the archived reference and Bingo. Each browser and implementation contributed 30 samples. The ratios use unrounded medians. WebKit's clock resolution limits precision. To reproduce the two experiments, use `npm run bench -- --only=native,bingo,react,vue,solid` and `npm run bench:tree:local`.

See the [five-way browser report](../benchmarks/results/v1.0.0/report.md) for native JS, Bingo, React, Vue and Solid across Chrome, Firefox and WebKit. It uses a separate 11-document trimmed mean for cold mounts. Its results should be interpreted separately from the 30-document medians above. For the targeted experiments see the [tree trials](../benchmarks/results/v1.0.0/tree.json), [row summary](../benchmarks/results/v1.0.0/summary.json) and [row samples](../benchmarks/results/v1.0.0/samples.json). Verify the frozen results with `npm run verify:v1`. The playground retains the earlier comparison for historical reference.

## Compatibility and limits

- The public 1.x application surface is the documented component, signal, form, routing, store and rendering APIs. Use matching versions of runtime, compiler, plugins and starter. Generated helper calls, internal classes, automatic inference and the DevTools protocol may evolve. Use explicit state and calculations for code that needs stable semantics.
- Unkeyed ambiguous siblings, dynamic list callbacks and recursive instances can lose local state on hot edits. Blocked history traversal may leave a duplicate entry. Guards run synchronously.
- Streaming awaits data between synchronous view sections. Nested promises and out-of-order patches are unsupported. Events before deferred activation are not replayed.
- Browser input tests synthesize composition events. Device keyboards, sustained device memory use and physical display delivery need [hardware validation](mobile.md). See the [roadmap](roadmap.md) for additional work.
