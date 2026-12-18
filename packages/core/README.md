# BingoX 1.2.0

BingoX is a TypeScript UI framework. Its runtime tracks the values each binding reads and updates the corresponding DOM nodes. This ES module includes signals, a scheduler and DOM bindings with no external runtime dependencies.

Version 1.2.0 adds [async actions, form bindings, draft recovery and incremental calculations](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/interactive-state.md). Each module has a separate entry point.

## Install the runtime

Run this command in an existing JavaScript or TypeScript project.

```sh
npm install bingox@1.2.0
```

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

JSX and reactive `let` declarations require the matching BingoX compiler. Use Node.js 22.18 or newer. Create an app with the [starter](https://www.npmjs.com/package/create-bingox) in a new lowercase folder.

```sh
npm create bingox@1.2.0 my-app
cd my-app
npm install
npm run dev
```

Open the URL printed by Vite and edit `src/main.tsx`. The starter loads the runtime from `vendor/`, so skip the separate runtime install above.

## Interactive state

- Import `action` from `bingox/async` to track pending requests, retry a failure or cancel work on disposal.
- Import `queryParam` and `defineBinding` from `bingox/forms` to sync URL filters or declare a custom input codec. The compiler handles `bind:number` and `bind:money`.
- Import `Remember` and `remember` from `bingox/memory` to separate drafts by account and record. Keep sensitive fields outside persisted state.
- Import `sumBy`, `countBy`, `avgBy` and `groupBy` from `bingox/compute` for incremental calculations. Use `.track()` in plain TypeScript.

Try the [order editor](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/interactive-state.md#edit-an-order) in a generated app. For mobile forms, see the [keyboard validation status](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/mobile.md#physical-validation). Android and iOS testing on physical devices remains pending.

## Component APIs

- Use [`bingox/components`](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/communication.md) for scoped context, refs and named slots. In JSX, import `emit` and `expose` by name so the compiler can connect them to the current component.
- Wrap a client view in [`ErrorBoundary`](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/errors.md) from `bingox/errors` to show a fallback and let the user retry a failed render.

The [API reference](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/api.md) lists the runtime exports and TypeScript types.

## Upgrade from 1.0 or 1.1

Before upgrading, save the app source, manifest, lockfile and any vendor snapshots together. Back up drafts from preview builds. Follow the [upgrade and rollback guide](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/migration.md) to review input behavior and update all four starter packages together.

[Getting started](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/getting-started.md) · [Components and APIs](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/guide.md) · [Source](https://github.com/ClarkPgOne/bingox/tree/v1.2.0) · [MIT license](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/LICENSE)
