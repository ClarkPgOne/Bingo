# Upgrade from BingoX 1.0.0

Upgrade to [BingoX 1.1.0](release.md) on an application branch. Keep the old lockfile and any `vendor/` directory together in source control so you can roll back. The main behavior change is that eligible destructured props now stay live by default.

## Upgrade a runtime-only project

If your project installs `bingox` from npm, run `npm install bingox@1.1.0` in the project directory. Explicit `signal` and `computed` code needs no JSX plugin. The standalone package does not include the router or store. If your project uses `file:vendor/core`, follow the starter instructions below.

## Upgrade a starter project

1. From the parent directory of your app, run `npm create bingox@1.1.0 upgrade-sample`. Choose a fresh destination alongside your app. You can also use the [starter archive](release.md#github-release-assets).
2. Compare the generated `package.json`, `tsconfig.json` and `vite.config.ts` with your app. Preserve application-specific options, dependencies and source files. If you edited `vendor/` locally, review the diff before replacing it.
3. Replace `vendor/core`, `vendor/router`, `vendor/store` and `vendor/vite-plugin` together from the new project. Keep the four `file:vendor/…` dependency paths. A registry runtime installed on top of the vendored one can split the reactive graph.
4. Run `npm config get install-links` in the app. For the default `false`, run `npm install`. For `true`, npm can keep old copies of local packages when their paths stay the same. Run `npm install --no-install-links` followed by `npm install --install-links` to refresh the existing lockfile and restore copied packages. These flags apply only to each command. If you normally supply `--install-links` on the command line, follow the same two steps and pass it to `npm ci` too.
5. Run `npm ls bingox @bingox/router @bingox/store @bingox/vite-plugin`. Verify that all four packages show `1.1.0` in both the output and `package-lock.json`. Run `npm ci` and `npm run build`, then run your application tests. Restart the dev server after changing compiler options.
6. Review the behavior checks below. Commit the four directories, lockfile and any migration changes together. To revert, restore that set from the prior app revision and rerun `npm ci`.

## Check prop reads

An eligible destructured parameter or top-level `const` destructuring now reads the current value. This includes aliases and literal defaults. A setup assignment keeps the original value. Use an explicit read when that difference affects pricing, validation or event handlers.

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
| Cannot resolve `bingox/components` or `bingox/errors` | Check the installed version and all four vendor snapshots. The 1.0.0 runtime predates both entries. |
| A label changed after upgrade | Compare the setup and live reads above. If many components rely on snapshots, enable the compatibility option during migration. |
| A context is read-only | Give the provider an update callback. Call `useSetter()` during descendant setup. Use [context tracing](communication-debug.md) to identify a closer provider. |
| A list loses focus or state | Give every row a stable unique key. Keep a single runtime across the router, store and app. |
| The lockfile still shows 1.0.0 | Check `npm config get install-links` and refresh copied packages as described in step 4. |

## What the upgrade test covers

`npm run test:upgrade` checks the SHA-512 digests of both published 1.0.0 tarballs before installing them. It tests the [old consumer](../tests/fixtures/upgrade/consumer.mjs) and a [starter with an order screen](../tests/fixtures/upgrade/Orders.tsx) before and after replacement. It covers linked and copied vendor packages, checks a clean install from each updated lockfile and exercises both 1.1 prop modes in Chromium, Firefox and WebKit. Use `BINGOX_BASELINE_DIR` for locally saved archives. The starter's build dependencies must also be cached to run with `npm_config_offline=true`.

Check the [API inventory](api.md) and [larger application workload](application-checks.md) for additional coverage. These fixtures cannot cover every downstream integration.
