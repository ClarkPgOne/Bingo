# BingoX

BingoX is a TypeScript UI framework. Reactive bindings update the DOM directly. The ES module runtime bundles its scheduler, reactive primitives and DOM bindings with no external runtime dependencies.

## Start with JSX

Use Node.js 22.18 or newer and a new lowercase folder name.

```sh
npm create bingox@1.0.0 my-app
cd my-app
npm install
npm run dev
```

The starter includes the BingoX compiler and Vite integration. The generated project resolves its local packages from `vendor/`.

## Use the runtime directly

```sh
npm install bingox
```

In an ES module with a bundler, use explicit signals without a JSX compiler.

```js
import { effect, signal } from 'bingox'

const count = signal(0)
const button = document.createElement('button')
document.body.append(button)
button.onclick = () => count.value++
const stop = effect(() => {
  button.textContent = 'Clicks: ' + count.value
})

// Call stop() when you remove the button.
```

[Guide](https://github.com/ClarkPgOne/bingox/blob/main/docs/guide.md) · [Source](https://github.com/ClarkPgOne/bingox) · [MIT license](https://github.com/ClarkPgOne/bingox/blob/main/LICENSE)
