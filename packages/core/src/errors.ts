import { draftContext } from './draft-context.js'
import {
  createRoot,
  fragment,
  onCleanup,
  signal,
  untrack,
  type Child,
  type Signal,
} from './index.js'

export interface ErrorBoundaryProps {
  children: Child
  fallback(error: unknown, retry: () => void): Child
}

// A retry saved by application code must not retain the view, its props or the
// thrown value. Only the callback from the current failure can request a mount.
function retry(version: Signal<number>, current: number) {
  return () => {
    if (untrack(() => version.value) === current) version.value = current + 1
  }
}

// Detached observers and nested providers can retain copies of this handler.
// Keep it outside the mount's closure and revoke every copy on branch disposal.
function branchHandler(report: (error: unknown) => void) {
  let active: typeof report | undefined = report
  onCleanup(() => {
    active = undefined
  })
  return (error: unknown) => {
    if (!active) throw error
    active(error)
  }
}

function identity<T>(value: T) {
  return value
}

/** Isolate a client-rendered branch and give its fallback a fresh mount on retry. */
export function ErrorBoundary(props: ErrorBoundaryProps): Child {
  if (typeof document === 'undefined')
    throw new Error('BingoX: ErrorBoundary requires a client mount')
  const version = signal(0)
  let failure: { error: unknown; revision: number } | undefined
  return () => {
    const current = version.value
    if (failure?.revision !== current) {
      failure = undefined
      try {
        return createRoot(() => {
          // Failed setup unwinds before the fallback runs. A later retry
          // disposes the previous branch before constructing the new one.
          const parent = draftContext()
          draftContext({
            values: parent?.values ?? Object.create(null),
            capture: parent?.capture ?? identity,
            remember: parent?.remember,
            onError: branchHandler((error) => {
              // Several queued descendants may fail before the fallback renders.
              if (failure) return
              failure = { error, revision: current + 1 }
              version.value = current + 1
            }),
          })
          return fragment([() => props.children])
        })
      } catch (error) {
        failure = { error, revision: current }
      }
    }
    // The fallback runs with the outer provider and error handler.
    return props.fallback(failure.error, retry(version, current))
  }
}
