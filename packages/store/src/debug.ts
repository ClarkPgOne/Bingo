import { onCleanup, type Signal } from 'bingox'
import { captureStore, signal } from 'bingox/debug'
import { deepSignal as plainSignal, reactive as wrap } from './index.js'
import { Handler, handlerOf, RAW } from './deep.js'

type Watch = NonNullable<ReturnType<typeof captureStore>>
type Key = string | symbol
const observers = new WeakMap<Handler, Map<Watch, Branch>>()

function path(base: string, key: Key) {
  if (typeof key === 'symbol') return base + '[' + String(key) + ']'
  if (/^[a-zA-Z_$][\w$]*$/.test(key)) return base + '.' + key
  return base + '[' + (/^(0|[1-9]\d*)$/.test(key) ? key : JSON.stringify(key)) + ']'
}

// Only reached objects get a path. Keep no strong references to the data or proxy.
// Several mounted views can watch the same canonical proxy independently.
class Branch {
  readonly ref: WeakRef<Handler>
  readonly children = new Map<Key, Branch>()
  constructor(
    handler: Handler,
    readonly watch: Watch,
    readonly name: string,
    readonly parent?: Branch,
    readonly key?: Key,
  ) {
    this.ref = new WeakRef(handler)
    let bindings = observers.get(handler)
    if (!bindings) {
      observers.set(handler, (bindings = new Map()))
      Object.setPrototypeOf(handler, DebugHandler.prototype)
    }
    bindings.set(watch, this)
  }

  child(key: Key, value: unknown) {
    const handler = handlerOf(value)
    const previous = this.children.get(key)
    if (previous && previous.ref.deref() === handler && handler) return
    previous?.release()
    if (!handler) return
    const alias = observers.get(handler)?.get(this.watch)
    if (alias) {
      // Prefer the last observed alias, but never move an ancestor below itself.
      for (let at: Branch | undefined = this; at; at = at.parent) if (alias === at) return
      alias.release()
    }
    this.children.set(key, new Branch(handler, this.watch, path(this.name, key), this, key))
  }

  release() {
    this.parent?.children.delete(this.key!)
    for (const child of this.children.values()) child.release()
    const handler = this.ref.deref()
    if (!handler) return
    const bindings = observers.get(handler)!
    bindings.delete(this.watch)
    if (!bindings.size) {
      observers.delete(handler)
      Object.setPrototypeOf(handler, Handler.prototype)
    }
  }
}

// Switch only the internal handler, never the user object or its proxy. The normal
// store has no debug checks in its property read, write or dependency paths.
class DebugHandler extends Handler {
  override get(target: object, key: Key, receiver: object) {
    const value = super.get(target, key, receiver)
    if (key === RAW || (typeof value === 'function' && !Object.hasOwn(target, key))) return value
    observers.get(this)?.forEach((branch) => {
      branch.watch.read(path(branch.name, key))
      if (typeof value === 'object' || branch.children.has(key)) branch.child(key, value)
    })
    return value
  }

  override has(target: object, key: Key) {
    if (key !== RAW) observers.get(this)?.forEach((b) => b.watch.read(path(b.name, key)))
    return super.has(target, key)
  }

  override ownKeys(target: object) {
    observers.get(this)?.forEach((b) => b.watch.read(b.name))
    return super.ownKeys(target)
  }

  override set(target: object, key: Key, value: unknown, receiver: object) {
    if (handlerOf(receiver) !== this) return super.set(target, key, value, receiver)
    const prior = Reflect.getOwnPropertyDescriptor(target, key)
    const length = Array.isArray(target) ? target.length : undefined
    const ok = super.set(target, key, value, receiver)
    const next = Reflect.getOwnPropertyDescriptor(target, key)
    // Inspect data descriptors only. Accessor backing writes pass through their own traps.
    if (ok && next && 'value' in next && (!prior || !Object.is(prior.value, next.value))) {
      observers.get(this)?.forEach((b) => {
        b.child(key, value)
        if (key !== 'length' || length === undefined)
          b.watch.write(path(b.name, key), prior?.value, next.value)
      })
    }
    if (length !== undefined) {
      const size = (target as unknown[]).length
      if (size !== length)
        observers.get(this)?.forEach((b) => {
          if (size < length)
            for (const [k, child] of b.children) {
              if (typeof k === 'string' && String(+k) === k && +k >= size && +k < length)
                child.release()
            }
          b.watch.write(b.name + '.length', length, size)
        })
    }
    return ok
  }

  override deleteProperty(target: object, key: Key) {
    const previous = Reflect.getOwnPropertyDescriptor(target, key)
    const ok = super.deleteProperty(target, key)
    if (ok && previous)
      observers.get(this)?.forEach((b) => {
        b.children.get(key)?.release()
        b.watch.write(path(b.name, key), previous.value, undefined)
      })
    return ok
  }
}

function observe(name: string) {
  let watch = captureStore()
  if (!watch) return
  let root: Branch | undefined
  onCleanup(() => {
    root?.release()
    root = watch = undefined
  })
  return (value: unknown) => {
    if (!watch) return
    const handler = handlerOf(value)
    if (root && root.ref.deref() === handler) return
    root?.release()
    root = handler ? new Branch(handler, watch, name) : undefined
  }
}

export function reactive<T extends object>(initial: T, name?: string): T {
  const proxy = wrap(initial)
  if (name !== undefined) observe(name)?.(proxy)
  return proxy
}

export function deepSignal<T>(initial: T, name?: string): Signal<T> {
  if (name === undefined) return plainSignal(initial)
  const attach = observe(name)
  if (!attach) return plainSignal(initial)
  const proxy = (value: T) => (value !== null && typeof value === 'object' ? wrap(value) : value)
  const first = proxy(initial)
  const state = signal<T>(first, name)
  attach(first)
  return {
    get value() {
      return state.value
    },
    set value(next) {
      const wrapped = proxy(next)
      attach(wrapped)
      state.value = wrapped
    },
  }
}
