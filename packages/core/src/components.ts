import { draftContext } from './draft-context.js'
import { effect, onCleanup, scopeContext, untrack, type Child } from './index.js'
import { contextValue, type ContextValue, ProviderViews, proposal } from './readonly-context.js'
export type { ContextValue } from './readonly-context.js'

type Key = string | symbol
type Update<T> = (next: T) => void
interface Token<T> {
  readonly key: symbol
  readonly defaultValue: T
}

/** Share a token across roots. Values and write permissions belong to individual providers. */
export interface Context<T> extends Token<T> {
  provide(value: T, update?: Update<T>): void
  use(): ContextValue<T>
  useSetter(): Update<T>
}

export interface ContextTraceEvent {
  readonly kind: 'provide' | 'consume' | 'setter' | 'update'
  /** IDs belong to one trace. Zero denotes a default or a legacy low-level provider. */
  readonly token: number
  readonly provider: number
  readonly writable: boolean
}

const TRACE = Symbol()
type Trace = (kind: ContextTraceEvent['kind'], token: object, entry: unknown) => void

function observer() {
  return (scopeContext()?.values as Record<symbol, Trace> | undefined)?.[TRACE]
}

/** Trace token methods in the current subtree without recording values or retaining providers. */
export function traceContext(listener: (event: ContextTraceEvent) => void): () => void {
  const ids = new WeakMap<object, number>()
  let last = 0
  function id(key: object) {
    const existing = ids.get(key)
    if (existing) return existing
    ids.set(key, ++last)
    return last
  }
  let sink: typeof listener | undefined = listener
  let notifying = false
  const record: Trace = (kind, token, entry) => {
    if (!sink || notifying) return
    notifying = true
    try {
      untrack(sink, {
        kind,
        token: id(token),
        provider: entry instanceof Binding ? id(entry) : 0,
        writable: entry instanceof Binding && !!entry.update,
      })
    } finally {
      notifying = false
    }
  }
  provide(TRACE, record)
  const stop = () => {
    sink = undefined
  }
  onCleanup(stop)
  return stop
}

class Binding<T> {
  private views?: ProviderViews
  update?: Update<T>
  constructor(private readonly read: () => T) {}
  grant(update: Update<T>) {
    this.update = (next) => {
      const value =
        this.views && next !== null && typeof next === 'object'
          ? untrack(() => proposal(next, this.views!))
          : next
      update(value)
    }
  }
  get value() {
    const value = this.read()
    if (this.update && value !== null && typeof value === 'object')
      this.views ??= new ProviderViews()
    return contextValue(value, this.views)
  }
}

function lookup<T>(token: Key | Token<T>, fallback?: T) {
  const key = typeof token === 'object' ? token.key : token
  const values = scopeContext()?.values as Record<Key, T | Binding<T>> | undefined
  if (values && key in values) return values[key]
  return typeof token === 'object' ? token.defaultValue : fallback
}

class ContextToken<T> implements Context<T> {
  readonly key = Symbol()
  constructor(readonly defaultValue: T) {}

  provide(value: T, update?: Update<T>) {
    if (update !== undefined && typeof update !== 'function')
      throw new TypeError('BingoX: the context update handler must be a function')
    const entry = value instanceof Binding ? value : new Binding(() => value)
    if (update) entry.grant(update)
    provide(this.key, entry)
    observer()?.('provide', this, entry)
  }

  use(): ContextValue<T> {
    const entry = lookup(this)
    observer()?.('consume', this, entry)
    return entry instanceof Binding ? entry.value : contextValue(entry as T)
  }

  useSetter(): Update<T> {
    const entry = lookup(this)
    const notify = observer()
    notify?.('setter', this, entry)
    if (!(entry instanceof Binding) || !entry.update)
      throw new Error('BingoX: this context is read-only. Pass an update callback to provide().')
    const update = entry.update
    if (!notify) return update
    return (next) => {
      notify('update', this, entry)
      update(next)
    }
  }

  // Compiler protocol. Capture the nearest binding during setup. A later event
  // reads that binding directly, without walking the currently active tree.
  __bingoxRead() {
    const entry = lookup(this)
    observer()?.('consume', this, entry)
    return entry instanceof Binding ? entry : { value: contextValue(entry) }
  }

  __bingoxLive(read: () => T) {
    return new Binding(read)
  }
}

export function createContext<T>(): Context<T | undefined>
export function createContext<T>(fallback: T): Context<T>
export function createContext<T>(fallback?: T): Context<T | undefined> {
  return new ContextToken(fallback)
}

export function provide<T>(token: Token<T>, value: NoInfer<T>): void
export function provide<T>(token: Key, value: T): void
export function provide<T>(token: Key | Token<T>, value: T) {
  const key = typeof token === 'object' ? token.key : token
  // A null prototype also makes string keys such as "__proto__" ordinary entries.
  const parent = draftContext()
  const values = Object.create(parent?.values ?? null)
  values[key] = value
  const frame = {
    values,
    capture,
    onError: parent?.onError,
    remember: parent?.remember,
  }
  if (scopeContext(frame) !== frame) throw new Error('BingoX: provide needs a root or component')
}

type Frame = NonNullable<ReturnType<typeof scopeContext>>
// Restore the parent even if a child throws. Keep tracking enabled in the reader.
function capture<T>(this: Frame, value: T): T {
  if (Array.isArray(value)) return value.map((child) => this.capture(child)) as T
  if (typeof value !== 'function') return value
  const frame = this
  return function (this: unknown, ...args: unknown[]) {
    const parent = scopeContext()
    try {
      scopeContext(frame)
      return frame.capture(value.apply(this, args))
    } finally {
      scopeContext(parent ?? null)
    }
  } as T
}

export function inject<T>(token: Token<T>): T
export function inject<T>(token: Key): T | undefined
export function inject<T>(token: Key, fallback: T): T
export function inject<T>(token: Key | Token<T>, fallback?: T): T | undefined {
  const entry = lookup(token, fallback)
  return entry instanceof Binding ? (entry.value as T) : entry
}

/** Prop pairs understood by JSX bind:name and emit('update:name', value). */
export type ModelProps<K extends string, T> = { readonly [P in K]: T } & {
  [P in K as `onUpdate${Capitalize<P>}`]: (next: T) => void
}

/** Event payload tuples become listener props, including events with no arguments. */
export type EventProps<Events extends { [K in keyof Events]: unknown[] }> = {
  [
    K in keyof Events & string as K extends `update:${infer Model}`
      ? `onUpdate${Capitalize<Model>}`
      : `on${Capitalize<K>}`
  ]?: (...args: Events[K]) => void
}

export interface Ref<T> {
  current: T | null
}
export type ComponentRef<T> = Ref<T> | ((instance: T | null) => void)
export type WithRef<T> = { ref?: ComponentRef<T> }

export function createRef<T>(): Ref<T> {
  return { current: null }
}

// The compiler supplies the component's original props as a hidden first argument.
// Event handlers keep a lexical reference and read the latest listener at dispatch.
type EventArgs<Events extends { [K in keyof Events]: unknown[] }> = {
  [K in keyof Events & string]: [name: K, ...args: Events[K]]
}[keyof Events & string]

export function emit<Events extends { [K in keyof Events]: unknown[] } = Record<string, unknown[]>>(
  ...event: EventArgs<Events>
): void
export function emit(props: unknown, ...args: unknown[]) {
  if (typeof props === 'string') throw new Error('BingoX: compile emit() inside a component')
  const event = args.shift()
  if (typeof event !== 'string' || !/^(?:update:)?[a-zA-Z][\w$]*$/.test(event))
    throw new TypeError('BingoX: invalid component event')
  const model = event.startsWith('update:')
  const key = model ? event.slice(7) : event
  const name = (model ? 'onUpdate' : 'on') + key.charAt(0).toUpperCase() + key.slice(1)
  untrack(() => {
    const listener = (props as Record<string, unknown> | undefined)?.[name]
    if (listener != null) {
      if (typeof listener !== 'function')
        throw new TypeError('BingoX: expected a listener for ' + name)
      listener(...args)
    }
  })
}

// A keyed successor can expose its handle before the previous owner leaves.
// Track live assignments, even if two owners expose the same handle.
interface RefOwner {
  handle: object
  previous?: RefOwner
  next?: RefOwner
}
const refOwners = new WeakMap<ComponentRef<object>, RefOwner>()

/** Compile-time call. Only the supplied public handle is assigned to the parent's ref. */
export function expose<T extends object>(handle: T): void
export function expose(props: WithRef<object> | undefined, handle?: object) {
  if (arguments.length < 2) throw new Error('BingoX: compile expose() inside a component')
  if (!props || !Object.hasOwn(props, 'ref')) return
  if (!handle || typeof handle !== 'object')
    throw new TypeError('BingoX: expected an exposed object')
  effect(() => {
    const ref = props.ref
    if (ref == null) return
    const owner: RefOwner = { handle, previous: refOwners.get(ref) }
    if (owner.previous) owner.previous.next = owner
    refOwners.set(ref, owner)
    onCleanup(() => {
      const { previous, next } = owner
      // Unlink even on out-of-order disposal. Only the latest owner can publish.
      if (previous) previous.next = next
      if (next) {
        next.previous = previous
        return
      }
      // A failed replacement leaves its predecessor mounted. Restore the
      // previous assignment before invoking user code, which may reenter.
      if (previous) refOwners.set(ref, previous)
      else refOwners.delete(ref)
      const value = previous?.handle ?? null
      if (typeof ref === 'function') ref(value)
      else if (ref.current === handle) ref.current = value
    })
    if (typeof ref === 'function') untrack(ref, handle)
    else ref.current = handle
  })
}

export type Slots<Name extends string, Data = void> = {
  [K in Name]?: (data: Data) => Child
}
type SlotProps<Name extends string, Data> = {
  name: Name
  slots?: Slots<Name, Data>
  children?: Child
} & ([Data] extends [void] ? { data?: Data } : { data: Data })

/** Resolve a named render function when the outlet is read. Only a missing slot uses fallback. */
export function Slot<Name extends string, Data = void>(props: SlotProps<Name, Data>): Child {
  return () => {
    const slots = props.slots
    const name = props.name
    const render = slots && Object.hasOwn(slots, name) ? slots[name] : undefined
    return render ? render(props.data as Data) : props.children
  }
}
