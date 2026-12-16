import {
  component,
  createDependency,
  isTracking,
  mount,
  onCleanup,
  type Component,
} from './index.js'

export interface Embedded<P extends object> {
  /** Replace all props. Omitted optional fields disappear. */
  update(next: P): void
  /** Stop updates and release the container. Safe to call repeatedly. */
  dispose(): void
}

// Keep the snapshot separate from the mounting closure so a disposed handle can release the host.
function liveProps<P extends object>(initial: P) {
  let current: P | undefined = { ...initial }
  const shape = createDependency()
  const fields = new Map<PropertyKey, ReturnType<typeof createDependency>>()
  function observe(key: PropertyKey) {
    if (!isTracking() || !current) return
    let dep = fields.get(key)
    if (!dep) fields.set(key, (dep = createDependency()))
    dep.track()
  }

  const props = new Proxy({} as P, {
    get(target, key) {
      observe(key)
      return Reflect.get(current ?? target, key)
    },
    has(target, key) {
      observe(key)
      return key in (current ?? target)
    },
    ownKeys(target) {
      shape.track()
      return Reflect.ownKeys(current ?? target)
    },
    getOwnPropertyDescriptor(target, key) {
      observe(key)
      return Reflect.getOwnPropertyDescriptor(current ?? target, key)
    },
    set: () => false,
    defineProperty: () => false,
    deleteProperty: () => false,
    preventExtensions: () => false,
    setPrototypeOf: () => false,
  })

  function update(next: P) {
    if (!current) return
    const previous = current
    current = { ...next }
    if (!shape.empty) {
      const before = Reflect.ownKeys(previous)
      const after = Reflect.ownKeys(current)
      if (before.length !== after.length || before.some((key, i) => key !== after[i]))
        shape.notify()
    }
    for (const [key, dep] of fields) {
      if (dep.empty) fields.delete(key)
      else if (
        Object.hasOwn(previous, key) !== Object.hasOwn(current, key) ||
        !Object.is(Reflect.get(previous, key), Reflect.get(current, key))
      )
        dep.notify()
    }
  }

  function release() {
    current = undefined
    fields.clear()
  }
  return { props, update, release }
}

/** Give a compiled BingoX component exclusive ownership of a host's children. */
export function embed<P extends object>(
  view: Component<P>,
  target: string | Element,
  initial: NoInfer<P>,
): Embedded<P> {
  const { props, update, release } = liveProps(initial)
  const dispose = mount(() => {
    onCleanup(release)
    return component(view, props)
  }, target)
  return { update, dispose }
}
