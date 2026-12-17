# BingoX 1.1.0

BingoX is a TypeScript UI framework. Its runtime tracks the values each binding reads and updates the corresponding DOM nodes. This ES module includes signals, a scheduler and DOM bindings with no external runtime dependencies.

Building a new app with JSX? Start with [create-bingox](https://www.npmjs.com/package/create-bingox). The starter includes the runtime and compiler.

## Install the runtime

Run this command in your existing JavaScript or TypeScript project.

```sh
npm install bingox@1.1.0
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

JSX and reactive `let` declarations require the BingoX compiler. Use Node.js 22.18 or newer with npm and choose a new lowercase directory name.

```sh
npm create bingox@1.1.0 my-app
cd my-app
npm install
npm run dev
```

Open the URL printed by Vite and edit `src/main.tsx`. The starter loads the runtime from `vendor/`, so skip the separate runtime install above.

## Component APIs in 1.1.0

- Use [`bingox/components`](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/communication.md) for scoped context, refs and named slots. In JSX, import `emit` and `expose` by name so the compiler can connect them to the current component.
- Wrap a client view in [`ErrorBoundary`](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/errors.md) from `bingox/errors` to show a fallback and let the user retry a failed render.

The [API reference](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/api.md) lists runtime exports and TypeScript types. Existing signal and effect code works with 1.1.0. If you use the starter, follow the [upgrade guide](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/migration.md) to update all four local packages together and review changes to prop destructuring and form events.

[Getting started](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/getting-started.md) · [Components and APIs](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/docs/guide.md) · [Source](https://github.com/ClarkPgOne/bingox) · [MIT license](https://github.com/ClarkPgOne/bingox/blob/v1.1.0/LICENSE)
