# BingoX 1.2.0-rc.4

BingoX is a TypeScript UI framework. Its runtime tracks the values each binding reads and updates the corresponding DOM nodes. This ES module includes signals, a scheduler and DOM bindings with no external runtime dependencies.

This release candidate adds optional entries for async actions, draft recovery, smart form inputs and incremental calculations. The published [runtime](https://www.npmjs.com/package/bingox) and [starter](https://www.npmjs.com/package/create-bingox) remain at 1.1.0.

## Install the runtime

In an existing JavaScript or TypeScript project, point npm at your local candidate tarball.

```sh
npm install /path/to/bingox-1.2.0-rc.4.tgz
```

For the published runtime, use `npm install bingox@1.1.0`. The following signal example works with either version.

Save this example as `counter.mjs` and run `node counter.mjs`.

```js
import { computed, effect, nextTick, signal } from 'bingox'

const count = signal(0)
const double = computed(() => count.value * 2)
const stop = effect(() => console.log(double.value))

count.value++
count.value++
await nextTick()
stop()
```

The effect prints `0` immediately. BingoX batches the two writes, so the next value is `4`. Calling `stop()` unsubscribes the effect.

## Connect a signal to the DOM

In a browser app with a bundler, add this code to your entry module.

```js
import { effect, signal } from 'bingox'

const count = signal(0)
const button = document.createElement('button')
button.onclick = () => count.value++
const stop = effect(() => {
  button.textContent = 'Clicks: ' + count.value
})
document.body.append(button)
```

Each click updates the button text. Call `stop()` when you remove the button.

## Create an app with JSX

JSX and reactive `let` declarations require the matching BingoX compiler. Use Node.js 22.18 or newer. From the directory containing both candidate tarballs, create an app in a new lowercase folder.

```sh
npm exec --offline --yes --package="$PWD/create-bingox-1.2.0-rc.4.tgz" -- create-bingox my-app
cd my-app
npm install
npm run dev
```

Open the URL printed by Vite and edit `src/main.tsx`. The starter loads the runtime from `vendor/`, so skip the separate runtime install above.

## Interactive state in the candidate

- Import `action` from `bingox/async` to track pending requests, retry a failure or cancel work on disposal.
- Import `queryParam` and `defineBinding` from `bingox/forms` to sync URL filters or declare a custom input codec. The compiler handles `bind:number` and `bind:money`.
- Import `Remember` and `remember` from `bingox/memory` to separate drafts by account and record. Keep sensitive fields outside persisted state.
- Import `sumBy`, `countBy`, `avgBy` and `groupBy` from `bingox/compute` for incremental calculations. Use `.track()` in plain TypeScript.

## Component APIs in 1.1.0

- Use [`bingox/components`](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/communication.md) for scoped context, refs and named slots. In JSX, import `emit` and `expose` by name so the compiler can connect them to the current component.
- Wrap a client view in [`ErrorBoundary`](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/errors.md) from `bingox/errors` to show a fallback and let the user retry a failed render.

The published [1.1 API reference](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/api.md) lists the earlier runtime exports and TypeScript types. Before upgrading, save the app source, manifest, lockfile and any vendor snapshots together. Back up preview drafts before changing builds. Follow the [candidate upgrade and rollback guide](https://github.com/ClarkPgOne/bingox/blob/codex/dev/docs/migration.md) to review input behavior and update all four starter packages together.

[Getting started](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/getting-started.md) · [Components and APIs](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/guide.md) · [Source](https://github.com/ClarkPgOne/bingox) · [MIT license](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/LICENSE)
