# Inspect context flow

Use matching versions of the BingoX compiler and runtime from 1.1 onward to trace component communication. See [component communication](communication.md) for the complete provider and consumer setup.

In the [playground](../README.md#run-the-playground), select **Props**, expand **Context activity** and toggle **Save $6 per seat**. The same provider number appears for the initial state and the requested change. The demonstration labels its own components and keeps the six most recent events.

Call `traceContext` once during synchronous setup, before providing a value or rendering consumers. The trace covers the current subtree. The function returns a stop callback and also stops when the owner is disposed.

```tsx
import { createContext, traceContext } from 'bingox/components'

const Theme = createContext('light')

function Switch() {
  const theme = Theme.use()
  const change = Theme.useSetter()
  return (
    <button onClick={() => change(theme === 'dark' ? 'light' : 'dark')}>
      {theme}
    </button>
  )
}

function Preferences() {
  if (import.meta.env.DEV) traceContext(event => console.log(event))
  let theme = 'dark'
  Theme.provide(theme, next => { theme = next })
  return <Switch />
}
```

Mounting `Preferences` records a provider, a consumer and a setter lookup. Clicking the button records an update request. The callback receives a `ContextTraceEvent` from `bingox/components`.

| Field | Meaning |
| --- | --- |
| `kind` | `provide` registers a binding. `consume` resolves a read. `setter` requests a writer. `update` requests a change through that writer. |
| `token` | Numeric identity of the context token within this trace. |
| `provider` | Numeric identity of the nearest binding. Zero indicates a default or low-level provider. |
| `writable` | Whether that binding supplies a callback. A denied setter lookup records `false` and still throws. |

The trace reports setup lookups and update requests. A parent can decline an update. To check the resulting state, use [state tracing](debug.md). The listener receives no values, functions or component references. Keep listeners observational and avoid throwing. Reads by the listener do not subscribe the surrounding effect.

The nearest trace handles new lookups. A setter keeps the trace from its lookup, even if called later from an event. Stopping that trace silences those callbacks. Independent roots and concurrent server requests have separate traces. Legacy `provide` and `inject` calls, component events and individual property accesses are outside this API.

## Returning nested data

A child can send a new record with `change({ ...profile, count: profile.count + 1 })`. The owner can still edit nested fields when it accepts the new record. Only views issued by that provider can recover their original references. References obtained from other providers and defaults remain read-only.

The runtime examines own data properties on plain records and arrays, including symbol fields, preserving cycles and shared references. It never rewrites the child's proposal or executes its getters. Class instances and native collections keep their normal behavior. For large updates, send only the changed data through an explicit callback where practical.

A setter expects the original type. If that type includes a mutable array, copy it to create a writable proposal. For a profile with string tags, use `change({ ...profile, tags: [...profile.tags, 'updated'] })`. Copy each nested array that needs to be mutable. Avoid casting away read-only types.
