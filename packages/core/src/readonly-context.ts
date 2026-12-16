type Opaque =
  | Function
  | Date
  | RegExp
  | Error
  | Promise<unknown>
  | ReadonlyMap<unknown, unknown>
  | ReadonlySet<unknown>
  | WeakMap<object, unknown>
  | WeakSet<object>
  | ArrayBuffer
  | ArrayBufferView

export type ContextValue<T> = T extends Opaque
  ? T
  : T extends object
    ? { readonly [K in keyof T]: ContextValue<T[K]> }
    : T

let views: WeakMap<object, object> | undefined

// Only a writer accepting proposals for this specific provider may recover its sources.
// Neither map keeps a departed consumer or a replaced source alive.
export class ProviderViews {
  readonly views = new WeakMap<object, object>()
  readonly sources = new WeakMap<object, object>()
}

function reject(): never {
  throw new TypeError('BingoX: context values are read-only')
}

/** Present a live view without freezing the provider's records or subscribing to unused fields. */
export function contextValue<T>(value: T, owner?: ProviderViews): ContextValue<T> {
  if (value === null || typeof value !== 'object') return value as ContextValue<T>
  if (views?.get(value) === value) return value as ContextValue<T>
  const existing = (owner ? owner.views : views)?.get(value)
  if (existing) return existing as ContextValue<T>

  const array = Array.isArray(value)
  const proto = Object.getPrototypeOf(value)
  if (proto !== null && proto !== (array ? Array.prototype : Object.prototype))
    return value as ContextValue<T>

  // A proxy over the source must return a frozen property's exact object, exposing
  // its mutable descendants. A separate target lets us protect those descendants too.
  const target: object = array ? [] : Object.create(proto)
  const view: object = new Proxy(target, {
    get(_, key, receiver) {
      return contextValue(Reflect.get(value, key, receiver), owner)
    },
    has: (_, key) => Reflect.has(value, key),
    ownKeys: () => Reflect.ownKeys(value),
    getOwnPropertyDescriptor(_, key) {
      const desc = Reflect.getOwnPropertyDescriptor(value, key)
      if (!desc) return
      // The array target owns a non-configurable, writable length. All actual
      // writes (including changes to length) are rejected by the traps below.
      if (array && key === 'length') return { ...desc, writable: true }
      const flags = { configurable: true, enumerable: desc.enumerable }
      if ('value' in desc)
        return { ...flags, value: contextValue(desc.value, owner), writable: false }
      return { ...flags, get: desc.get ? () => Reflect.get(view, key) : undefined }
    },
    set: reject,
    deleteProperty: reject,
    defineProperty: reject,
    setPrototypeOf: reject,
    preventExtensions: reject,
  })
  views ??= new WeakMap()
  if (owner) {
    owner.views.set(value, view)
    owner.sources.set(view, value)
  } else views.set(value, view)
  views.set(view, view)
  return view as ContextValue<T>
}

/** Restore only the provider's own views. Never rewrite a consumer's still-readable proposal. */
export function proposal<T>(next: T, owner: ProviderViews): T {
  const copies = new Map<object, object>()
  function visit(item: unknown): unknown {
    if (item === null || typeof item !== 'object') return item
    const source = owner.sources.get(item)
    if (source) return source
    // Defaults and other providers retain their own read-only boundaries.
    if (views?.get(item) === item || owner.views.has(item)) return item
    if (copies.has(item)) return copies.get(item)
    const proto = Object.getPrototypeOf(item)
    const array = Array.isArray(item)
    if (proto !== null && proto !== (array ? Array.prototype : Object.prototype)) return item

    // Copy only containers with changed edges. Register the draft before descending
    // so aliases, self-references and sparse arrays survive. Never invoke getters.
    const draft = array ? [] : Object.create(proto)
    copies.set(item, draft)
    const fields = Object.getOwnPropertyDescriptors(item)
    let changed = false
    for (const key of Reflect.ownKeys(fields)) {
      const desc = Reflect.get(fields, key)
      if (!('value' in desc)) continue
      const value = visit(desc.value)
      if (!Object.is(value, desc.value)) {
        desc.value = value
        changed = true
      }
    }
    if (!changed) {
      copies.set(item, item)
      return item
    }
    Object.defineProperties(draft, fields)
    if (!Object.isExtensible(item)) Object.preventExtensions(draft)
    return draft
  }
  return visit(next) as T
}
