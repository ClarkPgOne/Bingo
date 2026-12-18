# Create a BingoX 1.2.0-rc.4 app

`create-bingox` generates a TypeScript app with JSX, Vite and the BingoX compiler. To add signals to an existing JavaScript or TypeScript project, see the [BingoX runtime](https://www.npmjs.com/package/bingox).

## Create and run

The local candidate CLI includes a matching runtime, compiler, router and store. Use Node.js 22.18 or newer and a new lowercase folder name. From the directory containing the candidate tarball, run the following commands.

```sh
npm exec --offline --yes --package="$PWD/create-bingox-1.2.0-rc.4.tgz" -- create-bingox my-app
cd my-app
npm install
npm run dev
```

Scaffolding from the archive works offline. Installing build dependencies requires a populated cache or access to npm. For the published 1.1.0 starter, use `npm create bingox@1.1.0 my-app` for the first command.

Open the URL printed by Vite and click the counter twice. You should see **Clicks: 2** and **Double the count is 4**.

## Make your first edit

In `src/main.tsx`, change `const double = count * 2` to `const double = count * 3` and the label to `Triple the count is`. Save, click **Reset**, then click the counter twice. The result should read **Triple the count is 6**. The component uses [automatic mode](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/automatic.md) to recalculate the value when the count changes.

## Try the candidate bindings

In the candidate app, replace `src/main.tsx` with the following component. The input stores a USD amount in cents. Unmounting the view and returning to it restores the saved draft in the same tab.

```tsx
import { mount } from 'bingox'
import { remember } from 'bingox/memory'

function Price() {
  let cents = remember(1250, { key: 'price', storage: 'session' })
  return <label>Price <input bind:money={cents} currency="USD" /> {cents} cents</label>
}

mount(Price, '#app')
```

The starter also supports async save actions from `bingox/async`, URL parameters from `bingox/forms` and incremental row totals from `bingox/compute`.

## Build and preview

Stop the dev server with Ctrl+C. Run both commands from the app directory.

```sh
npm run build
npm run preview
```

The build checks TypeScript and writes the production files to `dist/`. Open the preview URL to check the result.

## Keep the starter packages together

Commit `vendor/` and `package-lock.json` with your app. The starter uses local `file:` dependencies for the runtime, router, store and Vite plugin. Running `npm install bingox` inside the starter can replace its local runtime.

## Upgrade from 1.0 or 1.1

Create a separate candidate app beside your existing project using the archive command above. Compare the generated configuration with your own and update `vendor/core`, `vendor/router`, `vendor/store` and `vendor/vite-plugin` together. Before switching builds, save the old project revision and copy important preview drafts outside the app. The [candidate upgrade guide](https://github.com/ClarkPgOne/bingox/blob/codex/dev/docs/migration.md) covers linked and copied installations, draft keys and rollback. Use the same install mode for `npm ls` and `npm ci`. Verify all four packages report `1.2.0-rc.4`.

From version 1.1 onward, simple destructured props track parent updates. Set `reactiveProps: false` on the Vite plugin to retain setup snapshots while migrating. Form bindings now commit before JSX event handlers on the same control run. See the [component guide](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/communication.md) for custom bindings, typed events, context and slots.

[Troubleshooting](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/getting-started.md#troubleshooting) · [Components and APIs](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/guide.md) · [Source](https://github.com/ClarkPgOne/bingox) · [MIT license](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/LICENSE)
