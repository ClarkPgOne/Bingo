import { Dependency, createDependency, isTracking, untrack } from '@bingo/core'

type Key = string | symbol
type Dep = ReturnType<typeof createDependency>

const proxies = new WeakMap<object, object>()
// Only the proxy traps know this key. Never write a marker to user data or allocate a
// second WeakMap entry for each node just in case a proxy is later assigned back.
const RAW = Symbol()

function raw(value: unknown) {
  if (value !== null && typeof value === 'object' && RAW in value) {
    const target = value[RAW]
    if (target && typeof target === 'object' && proxies.get(target) === value) return target
  }
  return value
}

// Avoid subscribing a writer to implicit length/index reads made by native mutators.
const mutators = new Map<Function, Function>()
for (const method of [
  Array.prototype.push,
  Array.prototype.pop,
  Array.prototype.shift,
  Array.prototype.unshift,
  Array.prototype.splice,
]) {
  mutators.set(method, function (this: unknown, ...args: unknown[]) {
    return untrack(() => Reflect.apply(method, this, args))
  })
}

function indexFrom(key: Key, min: number, max: number) {
  if (typeof key !== 'string') return false
  const n = Number(key)
  return Number.isInteger(n) && n >= min && n < max && String(n) === key
}

// Allocate only for objects with several read keys, enumeration or membership subscriptions.
class Fields {
  readonly values = new Map<Key, Dep>()
  readonly present = new Map<Key, Dep>()
  shape?: Dep
  private budget = 32
  private deleted?: Key[]

  // Unbounded, changing queries (even for missing properties) must not grow the maps forever.
  track(map: Map<Key, Dep>, key: Key) {
    let dep = map.get(key)
    if (!dep) {
      if (--this.budget === 0) {
        for (const fields of [this.values, this.present]) {
          for (const [name, slot] of fields) if (slot.empty) fields.delete(name)
        }
        this.budget = Math.max(32, this.values.size + this.present.size)
      }
      map.set(key, (dep = createDependency()))
    }
    dep.track()
  }

  forget(key: Key) {
    if (!this.values.has(key) && !this.present.has(key)) return
    if (!this.deleted) {
      this.deleted = []
      // Subscribers may still read a missing field, so wait for reconciliation.
      queueMicrotask(() => {
        for (const deleted of this.deleted!) {
          if (this.values.get(deleted)?.empty) this.values.delete(deleted)
          if (this.present.get(deleted)?.empty) this.present.delete(deleted)
        }
        this.deleted = undefined
      })
    }
    this.deleted.push(key)
  }
}

// A single observed property needs no separate dependency object. Its subscriptions
// live on the handler, which has exactly the same lifetime as the proxy.
class Handler extends Dependency implements ProxyHandler<object> {
  private field?: Key
  private fields?: Fields
  // Dirty computed values can outlive a detached branch through its subscription slot.
  // Remember only the property kind here. The WeakMap owns all raw-to-proxy links.
  private dataField = false

  private watch(key: Key) {
    if (this.field === key) {
      super.track()
    } else if (this.field === undefined || (this.empty && !this.fields?.values.has(key))) {
      this.dataField = false
      this.field = key
      super.track()
    } else {
      const fields = (this.fields ??= new Fields())
      fields.track(fields.values, key)
    }
  }

  private trigger(key: Key) {
    if (this.field === key) {
      this.dataField = false
      super.notify()
    } else this.fields?.values.get(key)?.notify()
  }

  get(target: object, key: Key, receiver: object) {
    if (key === RAW) return receiver === proxies.get(target) ? target : undefined
    const value = Reflect.get(target, key, receiver)
    if (
      typeof value === 'function' &&
      Array.isArray(target) &&
      mutators.has(value) &&
      !Object.hasOwn(target, key)
    )
      return mutators.get(value)
    if (isTracking()) this.watch(key)
    if (value === null || typeof value !== 'object') return value
    if (this.field === key && this.dataField && Object.isExtensible(target)) return reactive(value)
    // A proxy must return the exact value of a non-configurable, read-only own property.
    const desc = Reflect.getOwnPropertyDescriptor(target, key)
    if (desc && !desc.configurable && 'value' in desc && !desc.writable) return value
    if (this.field === key && desc?.configurable && 'value' in desc) this.dataField = true
    return reactive(value)
  }

  defineProperty(target: object, key: Key, desc: PropertyDescriptor) {
    if (this.field === key) this.dataField = false
    return Reflect.defineProperty(target, key, desc)
  }

  has(target: object, key: Key) {
    if (key === RAW) return true
    if (isTracking()) {
      const fields = (this.fields ??= new Fields())
      fields.track(fields.present, key)
    }
    return Reflect.has(target, key)
  }

  ownKeys(target: object) {
    if (isTracking()) {
      const fields = (this.fields ??= new Fields())
      ;(fields.shape ??= createDependency()).track()
    }
    return Reflect.ownKeys(target)
  }

  set(target: object, key: Key, input: unknown, receiver: object) {
    const value = raw(input)
    if (receiver !== proxies.get(target)) return Reflect.set(target, key, value, receiver)
    const desc = Reflect.getOwnPropertyDescriptor(target, key)
    // No getter, setter, length growth or new key on this path.
    if (desc?.writable && key !== 'length') {
      if (Object.is(raw(desc.value), value)) return true
      if (!Reflect.set(target, key, value)) return false
      this.trigger(key)
      return true
    }
    const length = Array.isArray(target) ? target.length : -1
    const ok = Reflect.set(target, key, value, receiver)
    if (length >= 0) {
      const next = (target as unknown[]).length
      if (next !== length) {
        this.trigger('length')
        if (next < length) this.truncate(next, length)
      }
      if (key === 'length') return ok
    }
    if (!ok) return false
    const added = !desc && Object.hasOwn(target, key)
    if (added || desc?.set || !Object.is(raw(desc?.value), value)) this.trigger(key)
    if (added) {
      this.fields?.present.get(key)?.notify()
      this.fields?.shape?.notify()
    }
    return true
  }

  deleteProperty(target: object, key: Key) {
    const had = Object.hasOwn(target, key)
    if (!Reflect.deleteProperty(target, key)) return false
    if (had) {
      this.trigger(key)
      const fields = this.fields
      fields?.present.get(key)?.notify()
      fields?.shape?.notify()
      fields?.forget(key)
    }
    return true
  }

  private truncate(length: number, oldLength: number) {
    // Assigning array.length skips the proxy's deleteProperty trap. Visit only tracked indices.
    if (this.field !== undefined && indexFrom(this.field, length, oldLength))
      this.trigger(this.field)
    const fields = this.fields
    if (!fields) return
    fields.shape?.notify()
    // Repeated pop/splice must not rescan all the remaining indices on every call.
    if (oldLength - length < fields.values.size + fields.present.size) {
      for (let i = length; i < oldLength; i++) {
        const key = String(i)
        fields.values.get(key)?.notify()
        fields.present.get(key)?.notify()
        fields.forget(key)
      }
      return
    }
    for (const map of [fields.values, fields.present]) {
      for (const [key, dep] of map) {
        if (indexFrom(key, length, oldLength)) {
          dep.notify()
          fields.forget(key)
        }
      }
    }
  }
}

/** Lazily observe plain data. Native objects and class instances retain their original receivers. */
export function reactive<T extends object>(value: T): T {
  const cached = proxies.get(value)
  if (cached) return cached as T
  if (raw(value) !== value) return value
  const proto = Object.getPrototypeOf(value)
  if (proto !== null && proto !== Object.prototype && !Array.isArray(value)) return value
  const proxy = new Proxy(value, new Handler()) as T
  proxies.set(value, proxy)
  return proxy
}
