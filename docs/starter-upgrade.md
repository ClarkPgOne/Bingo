# Check and upgrade a starter

Use the **target** version of `create-bingox` for both checks and upgrades. The 1.3 candidate includes these commands. The 1.2.0 starter predates them. For an application that imports only the registry runtime, see [runtime upgrades](migration.md#upgrade-a-runtime-only-project).

## Preview the changes

Save a complete application revision first. Include the lockfile, the four vendor directories and any local configuration. Stop the dev server and any process that writes to those paths.

From the candidate checkout with its dependencies installed, run the following commands. Replace `/path/to/app` with the application directory.

```sh
npm run create:app -- doctor /path/to/app
npm run create:app -- upgrade /path/to/app --dry-run
```

Alternatively, run `npm run pack:npm` in the checkout and unpack the generated `create-bingox` archive in a separate directory. From the application directory use the prebuilt CLI directly.

```sh
node /path/to/package/index.mjs doctor
node /path/to/package/index.mjs upgrade --dry-run
```

Both commands leave the project unchanged. `upgrade` defaults to a preview. Omitting the project path selects the working directory. To create a new application named `doctor` or `upgrade`, spell the path as `./doctor` or `./upgrade`.

For automation, pass `--json` to the prebuilt CLI. Read `versions` for the original package versions, `target` for the destination, `mode` for npm's install layout, `changes` for the planned paths and `issues` for blockers. A clean inspection exits with code 0 even when an upgrade is available. A failed check exits with code 1. Only a completed change reports `applied: true`.

## Apply and verify

After reviewing the preview, run the following in the candidate checkout.

```sh
npm run create:app -- upgrade /path/to/app --apply
npm run create:app -- doctor /path/to/app
```

With the prebuilt CLI use `node /path/to/package/index.mjs upgrade --apply` from the app directory. Run `doctor` again and expect an empty change list. Repeating the upgrade on a matching project leaves it unchanged.

In the application directory, verify a clean install using the original mode. Choose **one** install command.

| Mode                             | Command                     |
| -------------------------------- | --------------------------- |
| Linked                           | `npm ci --no-install-links` |
| Copied                           | `npm ci --install-links`    |
| Fresh starter without a lockfile | `npm install`               |

Run `npm run build`, restart the dev server and exercise your own application tests. Review the diff and commit the four vendor packages and any root lockfile changes together. Keep `node_modules` out of version control.

## Understand the safety checks

- The CLI verifies `core`, `router`, `store` and `vite-plugin` under `vendor/` against the target snapshot or the known public starters for 1.0.0, 1.1.0 and 1.2.0. It checks file paths and bytes, including extra files. It refuses mixed versions, local edits, unsupported snapshots and unexpected links.
- A standalone npm project must retain all four `file:vendor/…` paths. If present, the npm lockfiles must use version 3. The CLI checks the vendor records, exact peer pins, installed copies or links and duplicate BingoX runtimes. Restore a matching lockfile and install mode before retrying. Use the [manual migration procedure](migration.md#upgrade-a-starter-project) for customized or unsupported layouts, using a fresh starter from your intended target version.
- An npm workspace root or member needs a manual migration. A member can share a parent lockfile and installed modules even if both are absent in the member directory.
- The CLI checks incoming peer ranges against the exact target, including its prerelease suffix. A widget that requires `bingox@1.2.0` cannot use the candidate. A normal `^1.2.0` range also excludes a `1.3.0-rc` prerelease. Choose a compatible widget version or migrate manually. The CLI never rewrites third-party peer declarations.
- The CLI reads the declared names of direct local directory dependencies to detect aliases of BingoX packages. An unreadable local manifest, unsupported local archive or unresolved link needs manual review. Without an npm lockfile the CLI cannot inspect registry dependencies before installation. Install them first if you have added dependencies to a fresh starter.
- Applying an upgrade replaces the four packages, updates their npm lock entries and refreshes installed copies when needed. Linked installs keep their links. Application code, configuration, `package.json` and unrelated lock entries stay intact. The prebuilt CLI performs this work offline without running application scripts.

## Recover from an interruption

The CLI stages replacements in `.bingox-upgrade` inside the application. It checks each original again before the swap and inspects the result afterward. If a move or final check fails, it attempts to restore the originals in reverse order.

A crash or failed rollback can leave the staging directory on disk. The next run stops if that directory exists. Keep a copy of it, consult `paths.json` to match each `original-N` to the path at index `N` and [restore the saved revision](migration.md#roll-back-an-upgrade). Move the staging directory outside the application before rerunning `doctor`.
