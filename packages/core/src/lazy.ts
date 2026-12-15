import { signal, onCleanup } from '@bingo/reactivity'
import { component, type Child, type Component } from '@bingo/runtime-dom'

export interface LazyOptions {
  fallback?: () => Child
  error?: (reason: unknown) => Child
}

/** Cache a successful module load across mounts and ignore resolutions after unmount. */
export function lazy<P extends object = object>(
  load: () => Promise<{ default: Component<P> }>,
  options: LazyOptions = {},
): Component<P> {
  let pending: Promise<void> | undefined
  let loaded: Component<P> | undefined
  return (props) => {
    if (loaded) return component(loaded, props)
    const content = signal<(() => Child) | undefined>(options.fallback ?? (() => null))
    onCleanup(() => {
      content.value = undefined
    })
    pending ??= Promise.resolve()
      .then(load)
      .then(({ default: view }) => {
        if (typeof view !== 'function') throw new Error('Bingo: missing default component')
        loaded = view
      })
      .catch((error) => {
        pending = undefined
        throw error
      })
    pending.then(
      () => {
        if (content.value) content.value = () => component(loaded!, props)
      },
      (reason) => {
        if (content.value)
          content.value = () =>
            options.error ? options.error(reason) : 'Bingo: component load failed'
      },
    )
    return () => content.value?.()
  }
}
