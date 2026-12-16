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

function reject(): never {
  throw new TypeError('BingoX: context values are read-only')
}

/** Present a live view without freezing the provider's records or subscribing to unused fields. */
export function contextValue<T>(value: T): ContextValue<T> {
  if (value === null || typeof value !== 'object') return value as ContextValue<T>
  const existing = views?.get(value)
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
      return contextValue(Reflect.get(value, key, receiver))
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
      if ('value' in desc) return { ...flags, value: contextValue(desc.value), writable: false }
      return { ...flags, get: desc.get ? () => Reflect.get(view, key) : undefined }
    },
    set: reject,
    deleteProperty: reject,
    defineProperty: reject,
    setPrototypeOf: reject,
    preventExtensions: reject,
  })
  views ??= new WeakMap()
  views.set(value, view)
  views.set(view, view)
  return view as ContextValue<T>
}
