import { cancel, enqueue, reportErrors } from '@bingo/scheduler'

export interface ReadonlySignal<T> {
  readonly value: T
}
export interface Signal<T> {
  value: T
}
export { reportErrors }

type Cleanup = () => void
type Task = Cleanup | { stop(): void }
let owner: Scope | undefined
let active: Reaction | undefined

export function untrack<T>(fn: () => T): T
export function untrack<A, T>(fn: (value: A) => T, value: A): T
export function untrack<A, T>(fn: (value?: A) => T, value?: A): T {
  const previous = active
  active = undefined
  try {
    return arguments.length > 1 ? fn(value) : fn()
  } finally {
    active = previous
  }
}

function invoke(task: Task) {
  if (typeof task === 'function') task()
  else task.stop()
}

/** @internal Let cleanup finish before reporting errors. */
export function disposeTask(task: Task, errors: unknown[]) {
  try {
    invoke(task)
  } catch (error) {
    errors.push(error)
  }
}

export class Scope {
  declare protected tasks?: Task[] | Set<Task>
  add(fn: Task) {
    const tasks = this.tasks
    if (!tasks) {
      // Start small scopes with a short buffer instead of copying each
      // completed branch. Only populated entries participate in teardown.
      const entries = (this.tasks = new Array<Task>(4))
      entries[0] = fn
      entries.length = 1
      return
    }
    // Preserve duplicate cleanup calls when switching to indexed removal.
    if (Array.isArray(tasks)) tasks.push(fn)
    else tasks.add(tasks.has(fn) ? invoke.bind(null, fn) : fn)
  }
  delete(fn: Task) {
    let tasks = this.tasks
    if (Array.isArray(tasks)) {
      // A just-created observer can detach in constant time. Only an out-of-order
      // removal needs a membership index for the remaining siblings.
      if (tasks.at(-1) === fn) {
        tasks.pop()
        if (!tasks.length) this.tasks = undefined
        return
      }
      const list = tasks
      this.tasks = tasks = new Set()
      for (const task of list) this.add(task)
    }
    tasks?.delete(fn)
  }
  clear() {
    const tasks = this.tasks
    if (!tasks) return
    this.tasks = undefined
    untrack(() => {
      const list = Array.isArray(tasks) ? tasks : [...tasks]
      const errors: unknown[] = []
      for (let i = list.length; i;) disposeTask(list[--i], errors)
      reportErrors(errors, list.length > 1)
    })
  }
  // Used by detached rows and roots. Restore both contexts even if user setup fails.
  setup<T>(init: () => T): T {
    const parent = owner
    owner = this
    try {
      return untrack(init)
    } catch (error) {
      this.clear()
      throw error
    } finally {
      owner = parent
    }
  }
}

export function onCleanup(dispose: Cleanup) {
  if (!owner) throw new Error('Bingo: onCleanup needs a root or effect')
  owner.add(dispose)
}

// Keep the returned handle in a different lexical environment from the setup callback.
// A caller retaining an already-used disposer must not keep the view and its captures alive.
function rootDisposer(scope: Scope, parent?: Scope) {
  return function dispose() {
    parent?.delete(dispose)
    parent = undefined
    scope.clear()
  }
}

export function createRoot<T>(setup: (dispose: Cleanup) => T, detached = false): T {
  const parent = detached ? undefined : owner
  const scope = new Scope()
  const dispose = rootDisposer(scope, parent)
  parent?.add(dispose)
  try {
    return scope.setup(() => setup(dispose))
  } catch (error) {
    dispose()
    throw error
  }
}

export function isTracking() {
  return !!active
}
export function createDependency(): { track(): void; notify(): void; readonly empty: boolean } {
  return new Dependency()
}

/** Low-level subscription slot shared by signals and the optional store. */
export class Dependency {
  get empty() {
    return !this.first
  }
  // Two readers (an input and its validation text) can share a source without a set.
  // A third reader promotes the group until it empties, avoiding churn on reruns.
  // A generic dependency acquires its subscriber slot on demand.
  declare protected first?: Reaction | Set<Reaction>
  declare private second?: Reaction
  track(observer = active) {
    if (!observer) return
    const current = this.first
    if (!current) {
      // A new leaf and its first source need only the two inline links.
      this.first = observer
      if (!observer.firstDep) {
        observer.firstDep = this
        return
      }
    } else if (observer === current || observer === this.second) return
    else if (current instanceof Set) {
      if (current.has(observer)) return
      current.add(observer)
    } else if (!this.second) this.second = observer
    else {
      this.first = new Set([current, this.second, observer])
      this.second = undefined
    }
    if (!observer.firstDep) observer.firstDep = this
    else observer.link(this)
  }
  remove(sub: Reaction) {
    const current = this.first
    if (current === sub || (current instanceof Set && current.delete(sub) && !current.size)) {
      this.first = this.second
      if (this.first) this.second = undefined
    } else if (this.second === sub) this.second = undefined
  }
  notify(except?: Reaction) {
    const current = this.first
    // A single reader needs no snapshot of a sibling before invalidation.
    if (current instanceof Reaction && !this.second) {
      if (current !== except) current.invalidate()
    } else if (current instanceof Set) {
      for (const sub of current) if (sub !== except) sub.invalidate()
    } else {
      // Invalidating a computed can detach it and promote the second reader.
      const second = this.second
      if (current !== except) current?.invalidate()
      if (second !== except) second?.invalidate()
    }
  }
}

export class Cell<T> extends Dependency implements Signal<T> {
  // A proxy can intercept .value without changing the target descriptor.
  // Check the private brand without invoking proxy traps or retaining a registry.
  static plain(value: object): value is Cell<unknown> {
    return #brand in value && !Object.hasOwn(value, 'value')
  }
  #brand() {}
  peek() {
    return this.current
  }
  declare private current: T
  constructor(initial: T) {
    super()
    this.current = initial
    // Reserve the first reader next to the value. Most cells are immediately
    // observed and would otherwise grow on the first component subscription.
    this.first = undefined
  }
  get value() {
    if (active) this.track(active)
    return this.current
  }
  set value(next: T) {
    this.write(next)
  }
  // A control already showing the new value can skip its own notification.
  write(next: T, except?: Reaction) {
    if (Object.is(this.current, next)) return
    this.current = next
    this.notify(except)
  }
}

export function signal<T>(initial: T): Signal<T> {
  return new Cell(initial)
}

// An ordinary text binding has exactly one source.
// More complex expressions spill into an array, and can change their dependencies on every run.
export abstract class Reaction<Result = unknown> extends Scope {
  /** @internal */
  declare firstDep?: Dependency
  declare private secondDep?: Dependency
  declare private rest?: Dependency[]
  declare protected stopped?: boolean
  declare protected parent: Scope | undefined
  // A leaf with no independent disposer only needs the owner-to-leaf edge.
  constructor(attached = true, retainParent = true) {
    super()
    if (attached) {
      if (retainParent) this.parent = owner
      owner?.add(this)
    }
  }
  /** @internal The source has already populated firstDep. */
  link(dep: Dependency) {
    if (!this.secondDep) this.secondDep = dep
    else (this.rest ??= []).push(dep)
  }
  protected unlink() {
    this.firstDep?.remove(this)
    this.firstDep = undefined
    // Avoid materializing an unused second slot on single-source rows.
    if (this.secondDep) this.unlinkMore()
  }
  private unlinkMore() {
    this.secondDep!.remove(this)
    this.secondDep = undefined
    const deps = this.rest
    // A pop clears its slot while preserving capacity on the common short paths.
    if (deps) {
      if (deps.length > 128) this.rest = undefined
      while (deps.length) deps.pop()!.remove(this)
    }
  }
  private reset() {
    if (this.firstDep) this.unlink()
    if (this.tasks) this.clear()
  }
  stop() {
    if (this.stopped) return
    this.stopped = true
    cancel(this)
    this.parent?.delete(this)
    this.parent = undefined
    this.reset()
  }
  protected track() {
    const previous = active,
      parent = owner
    owner = active = this
    try {
      return this.execute()
    } finally {
      active = previous
      owner = parent
      if (this.stopped) this.reset()
    }
  }
  run() {
    if (this.stopped) return
    this.reset()
    // An onCleanup callback may have disposed this observer while it was resetting.
    if (!this.stopped) this.track()
  }
  protected abstract execute(): Result
  // Direct leaves and compiled branches need a slot only when first queued.
  declare slot?: number
  // Return the first result directly so DOM bindings need no persistent staging field.
  start() {
    try {
      return this.track()
    } catch (error) {
      this.stop()
      throw error
    }
  }
  invalidate() {
    enqueue(this)
  }
}

class Effect extends Reaction {
  // Effects commonly rerun. Reserve the slot so the first write keeps the same shape.
  override slot = 0
  constructor(private fn: (() => void) | undefined) {
    super()
  }
  protected execute() {
    const fn = this.fn
    fn!()
  }
  override stop() {
    this.fn = undefined
    super.stop()
  }
}
export function effect(fn: () => void): Cleanup {
  const watcher = new Effect(fn)
  watcher.start()
  return () => watcher.stop()
}

class Computed<T> extends Reaction implements ReadonlySignal<T> {
  readonly #dep = new Dependency()
  // A third state distinguishes reentrant reads from ordinary invalidation.
  #dirty: boolean | null = true
  #cached!: T
  constructor(private readonly read: () => T) {
    super()
  }
  override stop() {
    this.#cached = undefined as T
    super.stop()
  }
  override invalidate() {
    if (this.#dirty !== false) return
    this.#dirty = true
    this.#cached = undefined as T
    // Retain cleanup callbacks until reevaluation, but release obsolete inputs now.
    this.unlink()
    this.#dep.notify()
  }
  protected execute() {
    const read = this.read
    this.#dirty = null
    try {
      this.#cached = read()
      this.#dirty = false
    } catch (error) {
      this.#dirty = true
      this.unlink()
      throw error
    }
  }
  get value() {
    if (this.stopped) return untrack(this.read)
    if (this.#dirty === null) throw new Error('Bingo: circular computed value')
    this.#dep.track()
    if (this.#dirty) this.run()
    // The read itself may dispose its owner. Return that result without retaining it.
    const result = this.#cached
    if (this.stopped) this.#cached = undefined as T
    return result
  }
}
export function computed<T>(read: () => T): ReadonlySignal<T> {
  return new Computed(read)
}
