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
  let pending: Promise<{ default: Component<P> }> | undefined
  let loaded: Component<P> | undefined
  return (props) => {
    if (loaded) return component(loaded, props)
    const content = signal<() => Child>(options.fallback ?? (() => null))
    let disposed = false
    onCleanup(() => {
      disposed = true
    })
    pending ??= Promise.resolve()
      .then(load)
      .then((module) => {
        if (typeof module.default !== 'function')
          throw new Error('Bingo: lazy module needs a default component')
        loaded = module.default
        return module
      })
      .catch((error) => {
        pending = undefined
        throw error
      })
    pending.then(
      (module) => {
        if (!disposed) content.value = () => component(module.default, props)
      },
      (reason) => {
        if (!disposed)
          content.value = () =>
            options.error ? options.error(reason) : 'Bingo: component load failed'
      },
    )
    return () => content.value()
  }
}
