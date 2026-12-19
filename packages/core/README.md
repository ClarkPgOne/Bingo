# BingoX 1.3.0-rc.2

BingoX is a TypeScript UI framework. Its runtime tracks the values each binding reads and updates the corresponding DOM nodes. This ES module includes signals, a scheduler and DOM bindings with no external runtime dependencies.

**Candidate build.** The optional [form and draft APIs](https://github.com/ClarkPgOne/bingox/blob/codex/dev/docs/interactive-state.md) let you track edited fields and accept or discard changes. The stable npm version is [1.2.0](https://www.npmjs.com/package/bingox/v/1.2.0).

## Install the runtime

For the stable runtime, run this command in an existing JavaScript or TypeScript project.

```sh
npm install bingox@1.2.0
```

To test the candidate instead, build the [local archives](https://github.com/ClarkPgOne/bingox/blob/codex/dev/docs/release.md) and run `npm install /path/to/bingox-1.3.0-rc.2.tgz` in a separate project.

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

Open the URL printed by Vite and edit `src/main.tsx`. This creates a stable 1.2.0 app. For candidate JSX features, [generate a matching starter](https://github.com/ClarkPgOne/bingox/blob/codex/dev/docs/getting-started.md#try-the-candidate). Both starters load the runtime from `vendor/`, so skip the separate runtime install above.

## Interactive state

- Import `action` from `bingox/async` to track pending requests, retry a failure or cancel work on disposal.
- Import `queryParam` and `defineBinding` from `bingox/forms` to sync URL filters or declare a custom input codec. The compiler handles `bind:number` and `bind:money`.
- Import `Remember` and `remember` from `bingox/memory` to separate drafts by account and record. Keep sensitive fields outside persisted state.
- Import `sumBy`, `countBy`, `avgBy` and `groupBy` from `bingox/compute` for incremental calculations. Use `.track()` in plain TypeScript.

Try the [order editor](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/interactive-state.md#edit-an-order) in a generated app. For mobile forms, see the [keyboard validation status](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/mobile.md#physical-validation). Android and iOS testing on physical devices remains pending.

## Save or discard changes in the candidate

Use `createForm` from [`bingox/forms`](https://github.com/ClarkPgOne/bingox/blob/codex/dev/docs/forms.md) to track flat fields. Pass `form.ref` to the form and give each control a matching `name`. Read `form.edited` for changed fields, `form.errors` for messages and `form.pending` for input still being composed or delayed. Track network activity with a separate action.

In a component inside `Remember`, write `const draft = useDraft(form)` using [`bingox/memory`](https://github.com/ClarkPgOne/bingox/blob/codex/dev/docs/interactive-state.md). After validation, capture `const accept = draft.beginSave()` before sending the request. Call `accept()` only when that request succeeds. Further edits remain unsaved. To abandon a draft, call `draft.discard()`.

## Component APIs

- Use [`bingox/components`](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/communication.md) for scoped context, refs and named slots. In JSX, import `emit` and `expose` by name so the compiler can connect them to the current component.
- Wrap a client view in [`ErrorBoundary`](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/errors.md) from `bingox/errors` to show a fallback and let the user retry a failed render.

The [API reference](https://github.com/ClarkPgOne/bingox/blob/codex/dev/docs/api.md) lists the runtime exports and TypeScript types.

For upgrades to the candidate from 1.0.0, 1.1.0 or 1.2.0, see the [candidate migration guide](https://github.com/ClarkPgOne/bingox/blob/codex/dev/docs/migration.md). The starter CLI can [inspect existing projects](https://github.com/ClarkPgOne/bingox/blob/codex/dev/docs/starter-upgrade.md) before applying changes.

## Upgrade from 1.0 or 1.1

Before upgrading to stable 1.2.0, save the app source, manifest, lockfile and any vendor snapshots together. Back up drafts from preview builds. Follow the [upgrade and rollback guide](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/migration.md) to review input behavior and update all four starter packages together.

[Getting started](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/getting-started.md) · [Components and APIs](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/docs/guide.md) · [Source](https://github.com/ClarkPgOne/bingox/tree/codex/dev) · [MIT license](https://github.com/ClarkPgOne/bingox/blob/v1.2.0/LICENSE)
