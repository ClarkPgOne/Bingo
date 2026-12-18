# Upgrade from BingoX 1.0 or 1.1

Try [1.2.0-rc.2](release.md) on an application branch. Save the existing lockfile and any `vendor/` directory together so you can roll back. The candidate adds optional modules and compiler syntax. Existing 1.1 code keeps its prop defaults. For 1.0 applications, also [check prop reads](#check-prop-reads).

## Moving from rc.1

Save important draft contents outside the application before switching candidates. Generated field identifiers now include the module path, and nested `Remember` scopes use a more compact encoding. Drafts written with the earlier identifiers may no longer be found. Copy the contents into the new editor and save again. There is no automatic cross-account or cross-scope migration.

Use a stable, unique `key` on each explicit `remember()` field when moving or renaming its module. Keep the same wrapper hierarchy, account, record ID and schema version to address the same draft. Applications upgrading from 1.1.0 have no preview draft data to migrate.

## Upgrade a runtime-only project

Run `npm run test:npm` in the installed candidate checkout. From your application, run `npm install /absolute/path/to/bingox/dist/development/npm/1.2.0-rc.2/bingox-1.2.0-rc.2.tgz` with the path to that checkout. Keep the tarball available for subsequent installs. For the published release, use `npm install bingox@1.1.0` instead. Explicit `signal` and `computed` code needs no JSX plugin. The standalone package does not include the router or store. If your project uses `file:vendor/core`, follow the starter instructions below.

## Upgrade a starter project

1. From an installed candidate checkout, run `npm run create:app -- ../upgrade-sample` in a fresh location alongside your project. You can also use the [packaged CLI](release.md#create-an-app). For the published release, run `npm create bingox@1.1.0 upgrade-sample` from your app's parent directory.
2. Compare the generated `package.json`, `tsconfig.json` and `vite.config.ts` with your app. Preserve application-specific options, dependencies and source files. If you edited `vendor/` locally, review the diff before replacing it.
3. Replace `vendor/core`, `vendor/router`, `vendor/store` and `vendor/vite-plugin` together from the new project. Keep the four `file:vendor/…` dependency paths. A registry runtime installed on top of the vendored one can split the reactive graph.
4. Run `npm config get install-links` in the app. For the default `false`, run `npm install`. For `true`, npm can keep old copies of local packages when their paths stay the same. Run `npm install --no-install-links` followed by `npm install --install-links` to refresh the existing lockfile and restore copied packages. These flags apply only to each command. If you normally supply `--install-links` on the command line, follow the same two steps and pass it to `npm ci` too.
5. Run `npm ls bingox @bingox/router @bingox/store @bingox/vite-plugin`. Verify that all four packages show the selected version (`1.2.0-rc.2` for the candidate) in both the output and `package-lock.json`. Run `npm ci` and `npm run build`, then run your application tests. Restart the dev server after changing compiler options.
6. Review the behavior checks below. Commit the four directories, lockfile and any migration changes together. To revert, restore that set from the prior app revision and rerun `npm ci`.

## Check the candidate bindings

- Rebuild server and client entries together. The new [interactive state transforms](interactive-state.md) require the matching compiler. Check for existing `debounce` attributes on bound inputs and `action` attributes on buttons when reviewing generated code.
- For delayed inputs, validation runs before the model write. Blur or submit flushes a valid draft. Check invalid input and composition with the devices your app supports.
- Give stored drafts a record and account identifier. Change the schema version when stored data becomes incompatible. Check cancellation and recovery when switching accounts during a save.
- The [1.1 API surface](api.md#what-changes-in-11) remains available. Start with the versioned 1.1 packages when testing a rollback.

## Check prop reads

Since 1.1, an eligible destructured parameter or top-level `const` destructuring reads the current value. This includes aliases and literal defaults. A setup assignment keeps the original value. Use an explicit read when that difference affects pricing, validation or event handlers.

```tsx
function Summary(props: { title: string }) {
  const initial = props.title
  const { title: current } = props
  return <p>{initial} → {current}</p>
}
```

When the parent changes the title from A to B, the default 1.1 compiler displays **A → B**. The 1.0 compiler displays **A → A**. A direct `{props.title}` expression stays live in both. Nested patterns, rest properties and defaults that call user code retain JavaScript destructuring behavior. See [live props and defaults](communication.md#live-props-and-defaults).

To migrate gradually, set `reactiveProps: false` in the existing Vite plugin configuration. The same switch is available to `compile`. Use matching settings in server, hydration and client builds.

```ts
import { defineConfig } from 'vite'
import bingox from '@bingox/vite-plugin'

export default defineConfig({ plugins: [bingox({ hot: true, reactiveProps: false })] })
```

The switch restores snapshot semantics for destructuring. Other fixes and features stay enabled. Replace any intentional snapshots with explicit setup reads before removing the option.

## Review interaction changes

- **Form events** — same-control JSX handlers observe the committed model regardless of attribute order. If the handler needs the old value, keep it separately. Test composition and [multiple selection](forms.md) with your own input devices.
- **Select controls** — an explicitly selected empty option submits an empty string. Check your form parser for the distinction between an absent field and an empty value. Recheck selection after async options arrive.
- **Components** — align `bind:value` with `value` and `onUpdateValue`. Use either the shorthand or the explicit pair. Read shared records through context and ask the provider to update them using `useSetter()`. Supply the update function at the provider. See [component communication](communication.md).
- **Routing and cleanup** — await guarded navigation and check whether it was accepted. Keep cleanup in the owning view. A disposed [error boundary](errors.md) can no longer catch errors from a detached observer.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Cannot resolve `bingox/async`, `bingox/memory` or `bingox/compute` | Verify the candidate runtime and plugin versions. The published 1.1.0 packages predate these entries. |
| Cannot resolve `bingox/components` or `bingox/errors` | Check the installed version and all four vendor snapshots. The 1.0.0 runtime predates both entries. |
| A label changed after upgrade | Compare the setup and live reads above. If many components rely on snapshots, enable the compatibility option during migration. |
| A context is read-only | Give the provider an update callback. Call `useSetter()` during descendant setup. Use [context tracing](communication-debug.md) to identify a closer provider. |
| A list loses focus or state | Give every row a stable unique key. Keep a single runtime across the router, store and app. |
| The lockfile still shows an older version | Check `npm config get install-links` and refresh copied packages as described in step 4. |

## What the upgrade test covers

`npm run test:upgrade` verifies the published SHA-512 digests of `bingox` and `create-bingox` at both 1.0.0 and 1.1.0. It checks each runtime and starter before and after replacing the packages, compiles the existing TypeScript consumers and runs the [order screen](../tests/fixtures/upgrade/Orders.tsx). The 1.1.0 starter also runs an [invoice editor](../tests/fixtures/upgrade/Invoice.tsx) covering nested providers, model updates, public handles and error recovery.

The upgrade matrix covers linked and copied dependencies, clean installs from the updated lockfiles and both `reactiveProps` settings on the candidate in Chromium, Firefox and WebKit. The test checks the installed bytes in addition to the version strings. For offline checks, set `BINGOX_BASELINE_DIR` to a directory containing all four published tarballs named `<package>-<version>.tgz`. Cache the starter's build dependencies before setting `npm_config_offline=true`.

Check the [API inventory](api.md) and [larger application workload](application-checks.md) for additional coverage. These fixtures cannot cover every downstream integration.
