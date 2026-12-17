# BingoX

BingoX is a TypeScript UI framework. Its runtime tracks the values each binding reads and updates the corresponding DOM nodes. This ES module includes signals, a scheduler and DOM bindings with no external runtime dependencies.

Building a new app with JSX? Start with [create-bingox](https://www.npmjs.com/package/create-bingox). The starter includes the runtime and compiler.

## Install the runtime

Run this command in your existing JavaScript or TypeScript project.

```sh
npm install bingox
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

## Component communication in 1.1

Import `createContext`, `createRef`, `Slot` and the event and model helpers from `bingox/components`. The `bingox/errors` entry provides a client-side `ErrorBoundary`. Use the matching starter for compiler macros and JSX syntax. See the [1.0 upgrade guide](https://github.com/ClarkPgOne/bingox/blob/main/docs/migration.md) and [API inventory](https://github.com/ClarkPgOne/bingox/blob/main/docs/api.md).

If a keyed replacement fails during setup, the parent can still use the previous component’s exposed handle. Check the ref after the update settles.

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

JSX and reactive `let` declarations require the BingoX compiler. Use Node.js 22.18 or newer with npm and choose a new lowercase directory name.

```sh
npm create bingox@latest my-app
cd my-app
npm install
npm run dev
```

Open the URL printed by Vite and edit `src/main.tsx`. The starter loads the runtime from `vendor/`, so skip the separate runtime install above.

[Getting started](https://github.com/ClarkPgOne/bingox/blob/main/docs/getting-started.md) · [Components and APIs](https://github.com/ClarkPgOne/bingox/blob/main/docs/guide.md) · [Source](https://github.com/ClarkPgOne/bingox) · [MIT license](https://github.com/ClarkPgOne/bingox/blob/main/LICENSE)
