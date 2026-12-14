export {
  isTracking,
  createDependency,
  Dependency,
  signal,
  computed,
  effect,
  onCleanup,
  createRoot,
  untrack,
} from '@bingo/reactivity'
export type { Signal, ReadonlySignal } from '@bingo/reactivity'
export { nextTick, flushSync } from '@bingo/scheduler'
export { mount, element, template, fragment, component, For, listBlock } from '@bingo/runtime-dom'
export type { Child, Component, DOMAttributes, ForProps } from '@bingo/runtime-dom'

/** Compile-time macro: only valid as a component-level const initializer in JSX/TSX. */
export function derived<T>(_read: () => T): T {
  throw new Error('Bingo: derived() needs the Bingo compiler. Use computed() in plain TypeScript.')
}

export { lazy } from './lazy.js'
export type { LazyOptions } from './lazy.js'
