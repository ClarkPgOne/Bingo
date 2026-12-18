# BingoX roadmap

This table tracks development milestones. See the [release guide](release.md) for installation, compatibility and measured performance.

| Milestone | Available | Remaining work |
| --- | --- | --- |
| 0.1–0.2 | Signals, computed values, cleanup, direct DOM, events, two-way input template slots, [optional dense form layout](form-grid.md), conditional content and keyed lists. | Verify [multiple selection and composition](forms.md) with physical keyboards and extend accessibility checks. |
| 0.3 | JSX and TSX, local state, automatic array views, searches and explicit signal calculations, [automatic mode](automatic.md), static templates and selected component optimizations. | Extend inference only where semantics and diagnostics are clear. |
| 0.4 | Vite, a portable TypeScript starter and [hot updates](guide.md#5-hot-updates) that preserve compatible state, focus and selection across local and imported JSX components, including siblings with unique literal keys. | Keyed rows and recursive descendants now use scoped identities. Ambiguous, duplicate or missing keys can prevent restoration. |
| 0.5 | Runtime size checks, retention tests, [three-engine benchmarks](browser-performance.md) and [mobile touch emulation](mobile.md). | Meet both native timing targets consistently and validate on physical mobile devices. |
| 0.6 | [Hash and History routing, nested layouts, asynchronous guards, redirects](router.md), store, lazy components and a [working inventory and order demo](../examples/playground/src/admin/Admin.tsx). | Test additional history traversal patterns. The demo uses tab storage. |
| 0.7 | [Ordered streaming, hydration with opt-in public row keys, implicit table bodies, extended form bindings, nested asynchronous children, deferred activation and opt-in interaction replay](server.md), plus [static page generation](static.md). | Test mixed table sections. Out-of-order streaming patches remain open. |
| 1.0 | [Nested state tracing](debug.md), an [experimental Chromium DevTools panel with per-connection filters](devtools.md), [HTML, React and Vue integration](embedding.md), [diagnostics and component metadata](diagnostics.md). Recursive JSX optimizations, keyed list reconciliation, nested routing, asynchronous navigation guards, improved hot updates, server interaction replay and [paired performance checks](performance-checks.md). | Expand host and browser coverage, investigate recursive tree setup costs and test WebKit form layout under continuous input. |
| 1.1 | [Component communication](communication.md), reactive destructuring, typed model pairs and events, nested context, public handles, refs, scoped slots, [context tracing](communication-debug.md), [client error boundaries](errors.md) and [communication metadata](diagnostics.md#communication-metadata). | Extend [upgrade coverage](migration.md) to more applications and repeat the [application checks](application-checks.md) on physical devices. |
| 1.2 | [Interactive state](interactive-state.md) covers asynchronous actions, number and money bindings, draft restoration and incremental totals. Performance reports include paired timings and same-build controls. | Complete the [physical keyboard checks](mobile.md#physical-validation) on Android Chrome and iOS Safari. Continue monitoring short measurements with same-build controls. |

## Release checks

These checks cover the 1.2 release and help assess future changes. See the [release guide](release.md) for installation and the [upgrade guide](migration.md) for existing apps.

### P0. Protect existing applications

1. **Recover recursive first mount.** BingoX 1.2 inserts tracked strings directly on first use and recognizes DOM nodes before checking other child types. The draft hook lives in the provider frame. Keep both the workspace and distribution core within 4,608 bytes gzip and retain disposal, receiver, context and error recovery checks.
2. **Make regressions reproducible.** [Paired performance checks](performance-checks.md#chromium-first-mount-investigation) now use locked Playwright browsers. Compare the 1,024-leaf tree with 1.0.0 for recovery and with 1.1.0 for regressions. Target a median within 3% of 1.0.0 in two independent 48-pair runs on the same host. Review Linux CI samples separately. Keep all 18 performance checks and the separate 1.5× native research goal.
3. **Protect existing consumers.** The [upgrade matrix](migration.md#what-the-upgrade-test-covers) now verifies the 1.0 and 1.1 runtimes and starters, linked and copied dependencies, and both prop modes. Keep internal helpers out of the public root API.

### P1. Interactive state

| Work | Public API | Acceptance check |
| --- | --- | --- |
| 1. Save and cancel | `bingox/async`, button actions | Exercise exclusive, latest, queue and parallel requests. Check duplicate submission, rejection, retry and disposal. A stale response must never overwrite a newer record. |
| 2. Edit and navigate | `bingox/forms`, numeric and money bindings, codecs, debounce and `queryParam` | Test IME composition, invalid drafts, blur and submit, hydration, hash and history navigation, and rejected guards. A delayed write must stay with its original record. |
| 3. Restore drafts | `bingox/memory`, `Remember` and `remember` | Isolate accounts, records and schema versions. Test expiry, corrupt input, unavailable storage and scroll restoration. Keep secrets out of storage and URLs. Avoid adding draft lookups to ordinary signal creation. |
| 4. Recompute totals | `bingox/compute`, `sumBy`, `countBy`, `avgBy` and `groupBy` | Compare 10,000 rows with a full recomputation after edits, moves, duplicate contributions and removal. Include empty and fractional inputs. Verify removed rows release subscriptions. |

Run `npm run test:interactions` for the editor and navigation checks. The [packaged order editor](../examples/order-editor/Orders.tsx) adds a full order lifecycle to `npm run test:delivery`, including server rendering and hydration in the generated app.

### P2. Verify the packaged release

- **Exercise the whole editor.** Create a project with the packed CLI, edit an order, start a save, switch accounts, navigate back, recover a draft and retry. Check server rendering and hydration, keyboard focus, totals, pending state, cross-account isolation and cleanup. Run in Chromium, Firefox and WebKit. Repeat the [application checks](application-checks.md) for long sessions and retained memory.
- **Verify the upgrade and distribution.** Build both public packages, install from tarballs and repeat the upgrade matrix. Measure the optional entries separately. Verify the offline distribution, generated site, examples, API table and migration notes against the shipped contents. Exercise the packaged Quote playground as well as the workspace version.
- **Review a release candidate.** Run `npm run test:candidate` and review CI on the same revision. Record outstanding timing changes and failed attempts. Keep the published release unchanged until final approval. Multi-platform renderers remain outside this plan.

## Performance evidence

The core has a 4,608-byte gzip limit. The [sustained edit benchmark](list-edits.md) complements first-update and mount measurements. Verify the default form and [automatic large-form layout](form-grid.md#automatic-layout-for-large-forms) separately.

See the [archived browser measurements](release.md#measurements) for the earlier Bingo build at `5331c59`. The historical [10,000-row test](performance.md) took 1.59× native DOM creation time with sequential keys against a 1.3× target. Recorded [tree mount times](browser-performance.md#first-mount-versus-the-15-target) were 1.99× in Chrome, 2.48× in Firefox and 2.00× in WebKit against 1.5×. These reports describe their recorded builds. Use `npm run bench:current` to generate a separate five-way comparison in `test-results/browsers/report.md`. This command keeps the archived measurements and the playground snapshot intact. Use paired trials before attributing a difference to a particular change. Run `npm run bench:form-frames` for six balanced trials each of the Firefox and WebKit form workload. The reports go to `test-results/browsers/form-frames-firefox.md` and `test-results/browsers/form-frames-webkit.md`. Browser interaction checks verify behavior and data consistency independently of those timing goals.

## Check a change

Run `npm run test:delivery` to verify the distributable packages and applications, `npm run check` for the main suite, then `npm run test:devtools`, `npm run test:debug`, `npm run test:frames`, `npm run test:hot` and `npm run test:server` for the extension panel, update trace, frame scheduler, live starter edits and server example. Run `npm run test:touch` for portrait and landscape form interactions and `npm run test:grid` for the large form. The README lists the Firefox and WebKit playground commands. With the full Playwright Chromium build, run `npm run test:extension` to verify the installed panel in an isolated profile.
