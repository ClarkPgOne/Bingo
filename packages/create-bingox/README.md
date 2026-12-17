# Create a BingoX 1.1.0 app

`create-bingox` generates a TypeScript app with JSX, Vite and the BingoX compiler. To add signals to an existing JavaScript or TypeScript project, see the [BingoX runtime](https://www.npmjs.com/package/bingox).

## Create and run

Use Node.js 22.18 or newer with npm. Run these commands from the parent directory of your project. Choose a lowercase folder name that does not already exist.

```sh
npm create bingox@1.1.0 my-app
cd my-app
npm install
npm run dev
```

If npm asks to install `create-bingox`, confirm the prompt. Open the URL printed by Vite and click the counter twice. You should see **Clicks: 2** and **Double the count is 4**.

## Make your first edit

In `src/main.tsx`, change `const double = count * 2` to `const double = count * 3` and the label to `Triple the count is`. Save, click **Reset**, then click the counter twice. The result should read **Triple the count is 6**. The component uses [automatic mode](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/automatic.md) to recalculate the value when the count changes.

## Build and preview

Stop the dev server with Ctrl+C. Run both commands from the app directory.

```sh
npm run build
npm run preview
```

The build checks TypeScript and writes the production files to `dist/`. Open the preview URL to check the result.

## Keep the starter packages together

Commit `vendor/` and `package-lock.json` with your app. The starter uses local `file:` dependencies for the runtime, router, store and Vite plugin. Running `npm install bingox` inside the starter can replace its local runtime.

## Upgrade from 1.0.0

Run `npm create bingox@1.1.0 upgrade-sample` beside your app. Compare the generated configuration with your own and update `vendor/core`, `vendor/router`, `vendor/store` and `vendor/vite-plugin` together. Follow the [upgrade guide](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/migration.md) to refresh the lockfile and check all four installed versions.

Simple destructured props now track parent updates. Set `reactiveProps: false` on the Vite plugin to retain setup snapshots while migrating. Form bindings now commit before JSX event handlers on the same control run. See the [component guide](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/communication.md) for custom bindings, typed events, context and slots.

[Troubleshooting](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/getting-started.md#troubleshooting) · [Components and APIs](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/guide.md) · [Source](https://github.com/ClarkPgOne/bingox) · [MIT license](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/LICENSE)
