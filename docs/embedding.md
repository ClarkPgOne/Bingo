# Embed a BingoX component

Use `embed` from `bingox/embed` to put a compiled BingoX component inside a dedicated HTML element. The host owns that element. BingoX owns its children and removes any existing content on mount. Only the host application needs React or Vue.

## Compile the widget separately

Create the widget in a [BingoX starter project](getting-started.md#create-an-app) with its Vite plugin. For example, save this as `src/Counter.tsx`.

```tsx
export interface CounterProps {
  label: string
  onCount?: (count: number) => void
}

export function Counter(props: CounterProps) {
  let count = 0
  return (
    <button
      onClick={() => {
        count++
        props.onCount?.(count)
      }}
    >
      {props.label} ({count})
    </button>
  )
}
```

To produce an ES module, use a library build in the widget project.

```ts
// vite.config.ts
import { defineConfig } from 'vite'
import bingox from '@bingox/vite-plugin'

export default defineConfig({
  plugins: [bingox()],
  build: {
    lib: { entry: 'src/Counter.tsx', formats: ['es'], fileName: () => 'counter.js' },
    rollupOptions: { external: ['bingox'] },
  },
})
```

Run `vite build` in the widget project and copy `dist/counter.js` next to the host modules below. Use the same installation of `bingox` for the compiled module and the embed helper so subscriptions and cleanup share one runtime. The host bundler resolves the imports. Keep the host's usual React JSX or Vue transform. The BingoX plugin processes JSX and TSX files in its project, so enabling it across React source would also transform React components.

## Ordinary HTML

Give the page a `<div id="counter"></div>` and a `<button id="rename">Rename</button>`. Run this module after those elements exist.

```js
import { embed } from 'bingox/embed'
import { Counter } from './counter.js'

const onCount = (count) => console.log(count)
const widget = embed(Counter, '#counter', { label: 'Clicks', onCount })
const rename = document.querySelector('#rename')
rename.onclick = () => widget.update({ label: 'Votes', onCount })

export function teardown() {
  rename.onclick = null
  widget.dispose()
}
```

Call `teardown()` before removing the container. In TypeScript, `embed(view, target, initial)` infers the component's prop type and returns an `Embedded<Props>`. The target can be an element or a selector.

- `update(next)` replaces the complete set of own enumerable props. Include callbacks you want to keep. Omitting an optional property removes it.
- Read `props.label` directly in JSX. For a snapshot in either version, use `const initial = props.label`. The v1.1 compiler keeps [simple destructured props](communication.md#live-props-and-defaults) live. The props object is read-only and shallow. Replace nested objects or arrays when they change.
- Updates preserve local state and use BingoX's normal queue. Await `nextTick()` from `bingox` before reading updated DOM.
- `dispose()` releases listeners and effects, runs cleanup and clears the container. Further updates and repeated disposal are harmless. Mounting another BingoX root into that container also disposes the old root.

## React

Use an empty ref container. Forward the current props after each commit and clean up on unmount. The cleanup clears the handle so a second development mount can start fresh.

```jsx
import { useLayoutEffect, useRef } from 'react'
import { embed } from 'bingox/embed'
import { Counter } from './counter.js'

export function BingoXCounter(props) {
  const host = useRef(null)
  const widget = useRef(null)

  useLayoutEffect(() => {
    if (widget.current) widget.current.update(props)
    else widget.current = embed(Counter, host.current, props)
  })

  useLayoutEffect(
    () => () => {
      widget.current?.dispose()
      widget.current = null
    },
    [],
  )

  return <div ref={host} />
}
```

Render `<BingoXCounter label="Votes" onCount={setVotes} />` from a React component.

## Vue

Use a template ref and forward the widget's callback as a Vue event.

```vue
<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { embed } from 'bingox/embed'
import { Counter } from './counter.js'

const props = defineProps({ label: { type: String, required: true } })
const emit = defineEmits(['count'])
const host = ref(null)
const onCount = (count) => emit('count', count)
let widget

onMounted(() => {
  widget = embed(Counter, host.value, { label: props.label, onCount })
})
watch(
  () => props.label,
  (label) => widget?.update({ label, onCount }),
)
onBeforeUnmount(() => widget?.dispose())
</script>

<template>
  <div ref="host"></div>
</template>
```

Render `<BingoXCounter label="Votes" @count="setVotes" />` from a Vue parent.
