# Recovering from component errors

The v1.1 development build includes an optional `bingox/errors` entry for client-mounted applications. Use the [local starter](../README.md#create-a-standalone-application) and a matching compiler and runtime.

## Keep an editor usable

Wrap the part of the page that can fail. Keep the input and its state above the boundary so a failed preview leaves the editor usable.

```tsx
import { mount } from 'bingox'
import { ErrorBoundary } from 'bingox/errors'

function Preview(props: { source: string }) {
  return <pre>{JSON.stringify(JSON.parse(props.source), null, 2)}</pre>
}

function Editor() {
  let source = '{"city":"Paris"}'
  return (
    <section>
      <textarea aria-label="JSON source" bind:value={source} />
      <ErrorBoundary fallback={(_, retry) => (
        <button onClick={retry}>Fix the JSON and retry</button>
      )}>
        <Preview source={source} />
      </ErrorBoundary>
    </section>
  )
}

mount(Editor, '#app')
```

Remove the closing brace to show the fallback. Restore the brace and press the button. The preview mounts again using the current text. State owned inside the preview resets on retry.

## Handling failures

- A boundary catches a synchronous exception while creating its children or updating a descendant binding or effect. Render children inside the boundary so creation happens under its scope. An exception thrown earlier while constructing an argument is outside that scope.
- The nearest boundary shows its fallback after disposing the failed child scope. The callback receives the thrown value as `unknown` and a `retry()` function. Multiple queued failures in one branch show the first error. Sibling branches can still update.
- A retry schedules a fresh mount. Call it from an event or after a repair. Old retry callbacks cannot replace a later fallback. A fallback that throws is handled by the next outer boundary, if present.
- A detached root created with `createRoot(setup, true)` can outlive the branch that created it. Its scheduled errors reach the boundary only while that branch is mounted. After a fallback, retry or unmount, handle later errors in the detached work or at `flushSync()` or `await nextTick()`. Keep and call the root's disposer when that work ends.
- Local `try/catch` still works. A reader that catches a failed `computed` calculation can recover automatically on the next input change. Use this pattern for expected validation errors when the editor should update continuously.
- Handle exceptions from event listeners, rejected promises, timers and disposal in the code that owns them. Use the [lazy component error option](guide.md) for a failed module request. This boundary requires a client mount. Keep it outside server-rendered and hydrated trees.
