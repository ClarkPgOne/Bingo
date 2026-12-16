# BingoX roadmap

This table tracks development milestones. See the [1.0.0 release guide](release.md) for installation, compatibility and measured performance.

| Milestone | Available | Remaining work |
| --- | --- | --- |
| 0.1–0.2 | Signals, computed values, cleanup, direct DOM, events, two-way input template slots, [optional dense form layout](form-grid.md), conditional content and keyed lists. | Verify [multiple selection and composition](forms.md) with physical keyboards and extend accessibility checks. |
| 0.3 | JSX and TSX, local state, automatic array views, searches and explicit signal calculations, [automatic mode](automatic.md), static templates and selected component optimizations. | Extend inference only where semantics and diagnostics are clear. |
| 0.4 | Vite, a portable TypeScript starter and [hot updates](guide.md#5-hot-updates) that preserve compatible state, focus and selection across local and imported JSX components, including siblings with unique literal keys. | Keyed rows and recursive descendants now use scoped identities. Ambiguous, duplicate or missing keys can prevent restoration. |
| 0.5 | Runtime size checks, retention tests, [three-engine benchmarks](browser-performance.md) and [mobile touch emulation](mobile.md). | Meet both native timing targets consistently and validate on physical mobile devices. |
| 0.6 | [Hash and History routing, nested layouts, asynchronous guards, redirects](router.md), store, lazy components and a [working inventory and order demo](../examples/playground/src/admin/Admin.tsx). | Test additional history traversal patterns. The demo uses tab storage. |
| 0.7 | [Ordered streaming, hydration with opt-in public row keys, implicit table bodies, extended form bindings, nested asynchronous children, deferred activation and opt-in interaction replay](server.md), plus [static page generation](static.md). | Test mixed table sections. Out-of-order streaming patches remain open. |
| 1.0 | [Nested state tracing](debug.md), an [experimental Chromium DevTools panel with per-connection filters](devtools.md), [HTML, React and Vue integration](embedding.md), [diagnostics and component metadata](diagnostics.md). Recursive JSX optimizations, keyed list reconciliation, nested routing, asynchronous navigation guards, improved hot updates, server interaction replay and [paired performance checks](performance-checks.md). | Expand host and browser coverage, investigate recursive tree setup costs and test WebKit form layout under continuous input. |
| 1.1 (in development) | [Component communication](communication.md), reactive destructuring, typed model pairs and events, nested context, public handles, refs and scoped slots. | Verify upgrades in existing applications before release. |

## Performance evidence

The core has a 4,608-byte gzip target and a 5,120-byte limit. The [sustained edit benchmark](list-edits.md) complements first-update and mount measurements. Verify the default form and [automatic large-form layout](form-grid.md#automatic-layout-for-large-forms) separately.

See the [archived browser measurements](release.md#measurements) for the earlier Bingo build at `5331c59`. The historical [10,000-row test](performance.md) took 1.59× native DOM creation time with sequential keys against a 1.3× target. Recorded [tree mount times](browser-performance.md#first-mount-versus-the-15-target) were 1.99× in Chrome, 2.48× in Firefox and 2.00× in WebKit against 1.5×. These reports describe their recorded builds. Use `npm run bench:current` to generate a separate five-way comparison in `test-results/browsers/report.md`. This command keeps the archived measurements and the playground snapshot intact. Use paired trials before attributing a difference to a particular change. Run `npm run bench:form-frames` for six balanced trials each of the Firefox and WebKit form workload. The reports go to `test-results/browsers/form-frames-firefox.md` and `test-results/browsers/form-frames-webkit.md`. Browser interaction checks verify behavior and data consistency independently of those timing goals.

## Check a change

Run `npm run test:delivery` to verify the distributable packages and applications, `npm run check` for the main suite, then `npm run test:devtools`, `npm run test:debug`, `npm run test:frames`, `npm run test:hot` and `npm run test:server` for the extension panel, update trace, frame scheduler, live starter edits and server example. Run `npm run test:touch` for portrait and landscape form interactions and `npm run test:grid` for the large form. The README lists the Firefox and WebKit playground commands. With the full Playwright Chromium build, run `npm run test:extension` to verify the installed panel in an isolated profile.
