import { cancelJob, queueJob } from '@bingo/scheduler'

export interface ReadonlySignal<T> {
  readonly value: T
}
export interface Signal<T> {
  value: T
}
type Cleanup = () => void
type Task = Cleanup | { stop(): void }
let owner: Scope | undefined
let active: Observer | undefined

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

// Common case: a row or an effect has zero or one child. No collection or disposer closure is needed.
export class Scope {
  declare private tasks?: Task | Task[] | Set<Task>
  protected get hasTasks() {
    return !!this.tasks
  }
  add(fn: Task) {
    const tasks = this.tasks
    if (!tasks) {
      this.tasks = fn
      return
    }
    // Sibling components can register the exact same cleanup. Give only duplicates a
    // distinct entry so promotion to a Set never drops a registration.
    const task =
      typeof fn === 'function' &&
      (tasks === fn ||
        (tasks instanceof Set ? tasks.has(fn) : Array.isArray(tasks) && tasks.includes(fn)))
        ? () => fn()
        : fn
    if (Array.isArray(tasks)) {
      tasks.push(task)
      if (tasks.length > 8) this.tasks = new Set(tasks)
    } else if (tasks instanceof Set) tasks.add(task)
    else this.tasks = [tasks, task]
  }
  delete(fn: Task) {
    const tasks = this.tasks
    if (tasks === fn) this.tasks = undefined
    else if (tasks instanceof Set) {
      tasks.delete(fn)
      if (!tasks.size) this.tasks = undefined
    } else if (Array.isArray(tasks)) {
      const i = tasks.indexOf(fn)
      if (i !== -1) tasks.splice(i, 1)
      if (tasks.length === 1) this.tasks = tasks[0]
    }
  }
  clear() {
    const tasks = this.tasks
    if (!tasks) return
    this.tasks = undefined
    const previous = active
    active = undefined
    try {
      if (!(tasks instanceof Set) && !Array.isArray(tasks)) return invoke(tasks)
      const list = Array.isArray(tasks) ? tasks : [...tasks]
      const errors: unknown[] = []
      for (let i = list.length - 1; i >= 0; i--) {
        try {
          invoke(list[i])
        } catch (error) {
          errors.push(error)
        }
      }
      if (errors.length) throw new AggregateError(errors, 'Bingo: cleanup failed')
    } finally {
      active = previous
    }
  }
  // Used by detached rows and roots. Restore both contexts even if user setup fails.
  setup<T>(init: () => T): T {
    const parent = owner,
      previous = active
    owner = this
    active = undefined
    try {
      return init()
    } catch (error) {
      this.clear()
      throw error
    } finally {
      active = previous
      owner = parent
    }
  }
}

export function onCleanup(dispose: Cleanup) {
  if (!owner) throw new Error('Bingo: onCleanup needs a component, effect or root')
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
  return active !== undefined
}
export function createDependency(): { track(): void; notify(): void; readonly empty: boolean } {
  return new Dependency()
}

/** Low-level subscription slot shared by signals and the optional store. */
export class Dependency {
  get empty() {
    return this.subscribers === undefined
  }
  // Text + input bindings often share a source. Keep that pair inline even across re-runs.
  private subscribers?: Observer | Set<Observer>
  declare private second?: Observer
  track(observer = active) {
    const current = this.subscribers
    if (!observer) return
    if (!current) this.subscribers = observer
    else if (current === observer || this.second === observer) return
    else if (current instanceof Set) {
      if (current.has(observer)) return
      current.add(observer)
    } else if (!this.second) this.second = observer
    else {
      this.subscribers = new Set([current, this.second, observer])
      this.second = undefined
    }
    observer.link(this)
  }
  remove(sub: Observer) {
    const current = this.subscribers
    if (current === sub) {
      if (this.second) {
        this.subscribers = this.second
        this.second = undefined
      } else this.subscribers = undefined
    } else if (this.second === sub) this.second = undefined
    else if (current instanceof Set) {
      current.delete(sub)
      if (current.size === 1) this.subscribers = current.values().next().value
    }
  }
  notify(except?: Observer) {
    const current = this.subscribers
    if (current instanceof Set) {
      for (const sub of current) if (sub !== except) sub.invalidate()
    } else {
      // The first computed may unsubscribe while invalidating.
      const second = this.second
      if (current !== except) current?.invalidate()
      if (second !== except) second?.invalidate()
    }
  }
}

export class Cell<T> extends Dependency implements Signal<T> {
  peek() {
    return this.current
  }
  constructor(private current: T) {
    super()
  }
  get value() {
    this.track()
    return this.current
  }
  set value(next: T) {
    this.write(next)
  }
  // A control already showing the new value can skip its own notification.
  write(next: T, except?: Observer) {
    if (Object.is(this.current, next)) return
    this.current = next
    this.notify(except)
  }
}

export function signal<T>(initial: T): Signal<T> {
  return new Cell(initial)
}

// Two inline dependency slots cover a simple binding and e.g. a row plus one field.
// More complex expressions spill into an array, and can change their dependencies on every run.
abstract class Observer extends Scope {
  declare protected firstDep?: Dependency
  declare private secondDep?: Dependency
  declare private rest?: (Dependency | undefined)[]
  declare private used?: number
  declare protected stopped?: boolean
  declare protected parent: Scope | undefined
  constructor(attached = true) {
    super()
    if (attached) {
      this.parent = owner
      owner?.add(this)
    }
  }
  link(dep: Dependency) {
    if (!this.firstDep) this.firstDep = dep
    else if (!this.secondDep) this.secondDep = dep
    else {
      const i = this.used ?? 0
      ;(this.rest ??= [])[i] = dep
      this.used = i + 1
    }
  }
  protected unlink() {
    this.firstDep?.remove(this)
    this.secondDep?.remove(this)
    this.firstDep = this.secondDep = undefined
    const deps = this.rest
    if (deps) {
      // Reset only the live prefix. Reusing the backing store avoids reallocating
      // the same array when a long path is tracked again on the next update.
      for (let i = 0; i < this.used!; i++) {
        deps[i]!.remove(this)
        deps[i] = undefined
      }
      // Large one-off scans must not keep an oversized backing store alive.
      if (deps.length > 128 && this.used! < deps.length / 4) this.rest = undefined
      this.used = 0
    }
  }
  private reset() {
    this.unlink()
    this.clear()
  }
  stop() {
    if (this.stopped) return
    this.stopped = true
    this.parent?.delete(this)
    this.parent = undefined
    this.reset()
  }
  protected track() {
    const previous = active,
      parent = owner
    owner = active = this
    try {
      this.execute()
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
  protected abstract execute(): void
  abstract invalidate(): void
}

// Internal DOM bindings and public effects share tracking, lifecycle and the same queue.
export abstract class Reaction extends Observer {
  declare slot?: number
  start() {
    try {
      this.track()
    } catch (error) {
      this.stop()
      throw error
    }
  }
  invalidate() {
    queueJob(this)
  }
  override stop() {
    cancelJob(this)
    super.stop()
  }
}

class Effect extends Reaction {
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

class Computed<T> extends Observer implements ReadonlySignal<T> {
  private readonly dep = new Dependency()
  private dirty = true
  private evaluating = false
  private cached!: T
  constructor(private readonly read: () => T) {
    super()
  }
  override stop() {
    this.cached = undefined as T
    super.stop()
  }
  invalidate() {
    if (this.dirty) return
    this.dirty = true
    this.cached = undefined as T
    // Retain cleanup callbacks until reevaluation, but release obsolete inputs now.
    this.unlink()
    this.dep.notify()
  }
  protected execute() {
    const read = this.read
    this.evaluating = true
    try {
      this.cached = read()
      this.dirty = false
    } finally {
      this.evaluating = false
      if (this.dirty) this.unlink()
    }
  }
  get value() {
    if (this.stopped) return untrack(this.read)
    if (this.evaluating) throw new Error('Bingo: circular computed value')
    this.dep.track()
    if (this.dirty) this.run()
    // The read itself may dispose its owner. Return that result without retaining it.
    const result = this.cached
    if (this.stopped) this.cached = undefined as T
    return result
  }
}
export function computed<T>(read: () => T): ReadonlySignal<T> {
  return new Computed(read)
}
