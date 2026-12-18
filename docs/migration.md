# Upgrade from BingoX 1.0 or 1.1

Test [1.2.0](release.md) on an application branch. Before changing dependencies, save the full application revision, including `package.json`, the lockfile, source code, config files and any `vendor/` directory. Keep the old tarballs if the lockfile points to local archives. Record the original install mode and any command-line overrides.

BingoX 1.2 adds optional modules and compiler syntax. Existing 1.1 code keeps its prop defaults. For 1.0 applications, also [check prop reads](#check-prop-reads). If you tried a 1.2 release candidate, [review the changes since that build](#moving-from-rc5) before switching versions. [Back up drafts](#moving-from-rc1) first.

## Upgrade a runtime-only project

From your application directory run `npm install bingox@1.2.0`. For an offline package, use the [verified runtime archive](release.md#github-release-assets) and keep the tarball available for subsequent installs. Explicit `signal` and `computed` code needs no JSX plugin. The standalone package does not include the router or store. If your project uses `file:vendor/core`, follow the starter instructions below.

## Upgrade a starter project

1. From your app's parent directory, run `npm create bingox@1.2.0 upgrade-sample` to create a fresh project alongside yours. You can also use the [packaged CLI](release.md#github-release-assets).
2. Compare the generated `package.json`, `tsconfig.json` and `vite.config.ts` with your app. Preserve application-specific options, dependencies and source files. If you edited `vendor/` locally, review the diff before replacing it.
3. Replace `vendor/core`, `vendor/router`, `vendor/store` and `vendor/vite-plugin` together from the new project. Keep the four `file:vendor/…` dependency paths. A registry runtime installed on top of the vendored one can split the reactive graph.
4. Check `npm config get install-links` and the flags used by your build scripts. Use **one** of the two sequences below. The flags apply to individual commands.
5. In both `npm ls` and `package-lock.json`, verify that the four packages resolve to `1.2.0`. For linked dependencies the lockfile stores versions under `vendor/`. For copied dependencies inspect the entries under `node_modules/`.
6. Run the application tests, restart the dev server and review the behavior checks below. Keep all four vendor directories, the manifest, lockfile and migration changes together.

**Linked dependencies** (default)

```sh
npm install --no-install-links
npm ls --no-install-links bingox @bingox/router @bingox/store @bingox/vite-plugin
npm ci --no-install-links
npm run build
```

**Copied dependencies** (`install-links=true` or an explicit `--install-links`)

The file paths stay the same across versions, so npm may reuse old copies. Refresh the entries through links first. Use the copied mode for inspection, clean installation and CI.

```sh
npm install --no-install-links
npm install --install-links
npm ls --install-links bingox @bingox/router @bingox/store @bingox/vite-plugin
npm ci --install-links
npm run build
```

## Roll back an upgrade

Restore the original application revision, including its dependencies, lockfile, config, source and any four vendored packages. Remove imports and files added for 1.2 during migration. Restore the original local tarball paths if applicable. Run `npm ci` with the original install mode, then rebuild and rerun the app tests. A runtime-only installation also changes `package.json`. Restoring only the lockfile can leave it pointing at an incompatible manifest.

Confirm the runtime and starter match the version you actually used before the upgrade. A project on 1.0.0 should return to 1.0.0. Review saved drafts separately before resuming edits.

## Check the 1.2 bindings

- Rebuild server and client entries together. The new [interactive state transforms](interactive-state.md) require the matching compiler. Check for existing `debounce` attributes on bound inputs and `action` attributes on buttons when reviewing generated code.
- For number and money fields, check the initial value and any programmatic updates against `min`, `max` and `step`. Change a limit while the form is open and check that saving respects the new range. See [the validation example](#moving-from-rc5).
- For delayed inputs, validation runs before the model write. Blur or submit flushes a valid draft. Check invalid input and composition with the devices your app supports.
- Give stored drafts a record and account identifier. Change the schema version when stored data becomes incompatible. Check cancellation and recovery when switching accounts during a save.
- The [1.1 API surface](api.md#what-changes-in-11) remains available. Test [rollback](#roll-back-an-upgrade) against your own pre-upgrade revision.

## Check prop reads

Since 1.1, an eligible destructured parameter or top-level `const` destructuring reads the current value. This includes aliases and literal defaults. A setup assignment keeps the original value. Use an explicit read when that difference affects pricing, validation or event handlers.

```tsx
function Summary(props: { title: string }) {
  const initial = props.title
  const { title: current } = props
  return <p>{initial} → {current}</p>
}
```

When the parent changes the title from A to B, the default compiler in 1.1 and 1.2 displays **A → B**. The 1.0 compiler displays **A → A**. A direct `{props.title}` expression stays live in both. Nested patterns, rest properties and defaults that call user code retain JavaScript destructuring behavior. See [live props and defaults](communication.md#live-props-and-defaults).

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

## Moving from rc.5

For [number and money fields](interactive-state.md#input-bindings-and-query-parameters), check the initial value, external assignments and changes to reactive constraints. Earlier candidates could keep an incorrect validity state until the next input. With `<input bind:number={quantity} max={stock} />`, enter 9 when stock is 10, then reduce stock to 5. The form must block a normal submit. Raise stock back to 10 and check that Save submits 9. For `bind:money`, use minor currency units when setting the limits.

Read each section back to the candidate you used. The draft backup and [rollback](#roll-back-an-upgrade) steps apply in either direction.

## Moving from rc.4

The change from rc.4 to rc.5 affects benchmarks only. The performance runner uses longer batches and measures the reference twice as a control. If you saved a benchmark snapshot with rc.4 or earlier, [regenerate it using the current fixtures](performance-checks.md#compare-production-builds). Use the same batch sizes when comparing results. The new runner rejects older fixture fingerprints.

## Moving from rc.3

For a server-rendered editor that loads on demand, register [the island observer](server.md#replay-interactions-while-loading) before the first edit. Hydrate the existing controls synchronously in the loaded module using the same runtime. The observer preserves an active composition even with replay disabled. If the page cannot observe early input, keep fields disabled until the editor is ready. A standalone `hydrate()` cannot recover events that already happened.

Test with a delayed import. Start composing a note before the editor loads, then finish loading it. Submitting during composition must leave the draft and saved order unchanged. Confirm the text and submit again. The new note should be saved exactly once. Also verify that an ordinary early edit survives activation.

## Moving from rc.2

**External Vite modules.** When moving from rc.2 to rc.3 or later, back up drafts for files imported from outside the Vite root. These files now have separate path identities. Previously an external `src/Editor.tsx` and a local `src/Editor.tsx` could share a generated identifier in the same storage scope. An explicit key bypasses the generated name, so do not reuse the same explicit key for unrelated fields in that scope.

The app should import the matching runtime, compiler and Vite plugin. Verify that pressing Save during composition never sends a stale value, and that confirming text allows the next submit. If you started with rc.1, also review the [earlier draft changes](#moving-from-rc1).

## Moving from rc.1

While the old editor is still open, copy important drafts to a safe location outside the app, separately for each account and record. Do this **before** switching builds in either direction. In-memory drafts disappear on reload. Session storage is scoped to the tab and saved drafts can expire. Application rollback does not roll back browser storage.

| Draft in rc.1 | What to check in rc.2 and later |
| --- | --- |
| Automatically remembered local field | The generated name now includes the module path. Expect a fresh field when the identifier changes. |
| `remember()` without an explicit key | The old compiler used a path suffix. Vite uses a project-relative name for modules under its root. Short or deep paths can change. Check the order editor's note and lines even if the component name did not change. |
| Explicit `key` with no wrapper or one wrapper | The field can reuse its old entry if the storage, account, record, schema version and instance identity still match. |
| Nested `Remember` wrappers | Starting at the second level, the scope encoding changed for fields and scroll positions. Even an explicit field key does not preserve an old nested scope. |

There is no automatic draft migration. An old path suffix can also match a different module in the new build. If identity is uncertain, use a fresh schema `version` and verify the account, record and values before saving again. Keep a stable, unique `key` per explicit field and a distinct wrapper `id` per record. A numeric version and its string spelling are distinct. Applications upgrading directly from 1.0.0 or 1.1.0 have no preview drafts to migrate.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| Cannot resolve `bingox/async`, `bingox/memory` or `bingox/compute` | Verify that the runtime and plugin both use 1.2.0. The 1.1.0 packages predate these entries. |
| Cannot resolve `bingox/components` or `bingox/errors` | Check the installed version and all four vendor snapshots. The 1.0.0 runtime predates both entries. |
| A label changed after upgrade | Compare the setup and live reads above. If many components rely on snapshots, enable the compatibility option during migration. |
| A context is read-only | Give the provider an update callback. Call `useSetter()` during descendant setup. Use [context tracing](communication-debug.md) to identify a closer provider. |
| A list loses focus or state | Give every row a stable unique key. Keep a single runtime across the router, store and app. |
| The lockfile still shows an older version | Check `npm config get install-links` and follow the copied dependency sequence in [the starter upgrade](#upgrade-a-starter-project). |

## What the upgrade test covers

`npm run test:upgrade` verifies the published SHA-512 digests of `bingox` and `create-bingox` at both 1.0.0 and 1.1.0. It checks each runtime and starter before and after replacing the packages, compiles the existing TypeScript consumers and runs the [order screen](../tests/fixtures/upgrade/Orders.tsx). The 1.1.0 starter also runs an [invoice editor](../tests/fixtures/upgrade/Invoice.tsx) covering nested providers, model updates, public handles and error recovery.

The upgrade matrix covers linked and copied dependencies, clean installs from the updated lockfiles and both `reactiveProps` settings for 1.2.0 in Chromium, Firefox and WebKit. The test compares installed copies against the vendored files. It restores both published runtime fixtures and runs their original consumers. It also restores each starter in both installation modes and rebuilds it from its original lockfile. The browser matrix covers the baseline and upgrade. The rollback check verifies reinstallation and compilation. For offline checks, set `BINGOX_BASELINE_DIR` to a directory containing all four published tarballs named `<package>-<version>.tgz`. Cache the starter's build dependencies before setting `npm_config_offline=true`.

Check the [API inventory](api.md) and [larger application workload](application-checks.md) for additional coverage. These fixtures cannot cover every downstream integration.
