# Production application checks

Run `npm run test:application` with the locked dependencies and the Playwright browsers installed. For an extended Chromium heap check, run `npm run test:application -- --long`. The script writes `test-results/application.json` with gzip byte counts, browser versions, lifecycle counters and Chromium samples.

## What gets built

The check installs both local npm archives into a temporary directory with a fresh, offline cache. It generates a project with the packaged CLI and copies in the [warehouse fixture](../tests/fixtures/application/main.tsx). The generated router, store and Vite plugin use the standalone runtime from the installed npm archive. The workspace supplies only the locked build tools. TypeScript checks the project and Vite builds it for production.

The entry includes the dashboard, warehouse layout, inventory, routing and shared state. The form helper belongs to the dynamically imported editor. The test checks Rollup's removed exports for unused core functions, rejects workspace modules in the browser build and allows two JavaScript chunks. The entry budget is 12 KiB gzip and the editor budget is 4 KiB gzip. These are fixture budgets including application code, separate from the full core measurement in `npm run size`.

## How to read the results

Each browser rejects a guarded route before loading the editor, then completes 30 cycles through the dashboard, inventory and editor. Each cycle reverses 2,048 string-keyed rows in place, changes the layout's context and opens a 129-input form. The checks cover layout identity, scoped slots, component models, exposed methods and persistence of a store update after navigation. The editor should load once.

After every six cycles the check compares mounts with cleanup calls. An editor effect reads a shared signal. Pulsing it after leaving the editor must produce no notification. All three engines must finish with an empty mount point and no uncaught page errors.

Chromium also reports JavaScript heap usage, DOM nodes and event listeners after forced garbage collection on the dashboard. Relative to cycle six, final growth must stay below 2 MiB, 128 nodes and 32 listeners. The extended run increases Chromium to 120 cycles. Review the sample trend for steady growth even within these tolerances. Firefox and WebKit use lifecycle assertions only. This synthetic workload cannot establish a memory bound for every application.
