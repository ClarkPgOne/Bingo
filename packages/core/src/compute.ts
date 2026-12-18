import { Dependency, Reaction, untrack, type ReadonlySignal } from '@bingox/reactivity'

// Invalidation is synchronous. Only a read of the result executes dirty selectors.
class Item<T, V> extends Reaction {
  count = 0
  queued = true
  value!: V
  constructor(
    readonly item: T,
    private select: (item: T) => V,
    private mark: (entry: Item<T, V>) => void,
  ) {
    super(false)
  }
  protected execute() {
    const select = this.select
    this.value = select(this.item)
  }
  override invalidate() {
    // The pending read will subscribe to the next selector path.
    this.unlink()
    this.mark(this)
  }
}

// Map uses SameValueZero, while a selector can distinguish -0 and +0.
const negativeZero = Symbol()

class Aggregate<T, V, R> extends Reaction implements ReadonlySignal<R> {
  private dependency = new Dependency()
  private rows = new Map<T | typeof negativeZero, Item<T, V>>()
  private dirty: Item<T, V>[] = []
  private structural = true
  private reading = false
  private pending = false
  private sequence: Item<T, V>[] = []
  private total = 0
  private magnitude = 0
  private ordered = false
  private result!: R

  constructor(
    private source: () => readonly T[],
    private select: (item: T) => V,
    private kind: 'sum' | 'count' | 'average' | 'group',
    attached = true,
  ) {
    super(attached)
  }

  // A shared input can invalidate every row at once. Wake consumers only
  // once per pending read, including when an earlier selector threw.
  private notify() {
    if (this.pending) return
    this.pending = true
    this.dependency.notify()
  }

  private mark = (entry: Item<T, V>) => {
    // A failed selector may still have live dependencies while waiting for retry.
    if (!entry.queued) {
      entry.queued = true
      this.dirty.push(entry)
    }
    this.notify()
  }

  override invalidate() {
    this.structural = true
    this.notify()
  }

  // Observe the array separately from its members. Reorders and replacements can
  // change membership, but do not invalidate selectors on retained objects.
  protected execute() {
    const read = this.source
    const items = read()
    // Read each position once, including arrays with getter-backed elements.
    const sequence: Item<T, V>[] = []
    for (const entry of this.rows.values()) entry.count = 0
    for (let i = 0, length = items.length; i < length; i++) {
      if (!(i in items)) continue
      const item = items[i]
      const key = Object.is(item, -0) ? negativeZero : item
      let entry = this.rows.get(key)
      if (!entry) {
        entry = new Item(item, this.select, this.mark)
        this.rows.set(key, entry)
        this.dirty.push(entry)
      }
      entry.count++
      sequence.push(entry)
    }
    this.prune(false)
    this.sequence = sequence
    this.structural = false
  }

  private prune(all: boolean) {
    let errors: unknown[] | undefined
    let removed = false
    for (const [key, entry] of this.rows) {
      if (!all && entry.count) continue
      if (entry.queued) removed = true
      this.rows.delete(key)
      try {
        entry.stop()
      } catch (error) {
        // One broken cleanup must not leave other rows subscribed.
        ;(errors ??= []).push(error)
      }
    }
    if (removed && !all) this.dirty = this.dirty.filter((entry) => entry.count)
    if (errors?.length === 1) throw errors[0]
    if (errors) throw new AggregateError(errors, 'BingoX: aggregate cleanup failed')
  }

  private amount(value: V) {
    return this.kind === 'count' ? Number(Boolean(value)) : Number(value)
  }

  // Delta arithmetic is exact only within the safe integer range. Preserve array
  // order for fractional numbers, non-finite values and large cancelling sums.
  private accumulate(value: number, count: number) {
    this.total += value * count
    if (this.ordered) return
    this.magnitude += Math.abs(value) * count
    if (!Number.isSafeInteger(value) || !Number.isSafeInteger(this.magnitude)) this.ordered = true
  }

  private refresh(): R {
    let rebuild = this.structural || this.ordered
    if (this.structural) this.run(true)
    // An array avoids one Set insertion and deletion for every affected row.
    const queue = this.dirty
    for (let i = 0; i < queue.length; i++) {
      const entry = queue[i]
      const previous = entry.value
      try {
        entry.run(true)
      } catch (error) {
        queue.splice(0, i)
        throw error
      }
      entry.queued = false
      if (rebuild || Object.is(previous, entry.value)) continue
      if (this.kind === 'group') rebuild = true
      else {
        this.accumulate(this.amount(previous), -entry.count)
        this.accumulate(this.amount(entry.value), entry.count)
      }
    }
    queue.length = 0
    if (this.kind === 'group') {
      // If a field changed but every selected key is unchanged, retain the
      // map and its ordered buckets without scanning unrelated rows.
      if (!rebuild) return this.result
      const groups = new Map<V, T[]>()
      this.sequence.forEach(({ item, value: key }) => {
        const group = groups.get(key)
        if (group) group.push(item)
        else groups.set(key, [item])
      })
      return groups as R
    }
    if (rebuild || this.ordered) {
      // One ordered pass preserves native rounding and detects when it is
      // safe to use integer deltas again after the last fraction disappears.
      this.total = this.magnitude = 0
      this.ordered = false
      for (const entry of this.sequence) this.accumulate(this.amount(entry.value), 1)
    }
    return (this.kind === 'average' ? this.total / this.sequence.length : this.total) as R
  }

  get value(): R {
    if (this.reading) throw new Error('BingoX: circular aggregate')
    if (this.stopped) {
      // Match computed() after disposal without reattaching to a live owner.
      const once = new Aggregate<T, V, R>(this.source, this.select, this.kind, false)
      this.reading = true
      try {
        return untrack(() => once.value)
      } finally {
        this.reading = false
        once.stop()
      }
    }
    this.dependency.track()
    if (this.structural || this.dirty.length) {
      this.reading = true
      try {
        return (this.result = untrack(() => this.refresh()))
      } catch (error) {
        // A failed source or array getter leaves no valid membership. Release
        // both the old selectors and partially discovered rows. Keep the source
        // reaction itself subscribed so corrected data can wake consumers.
        if (this.structural) {
          try {
            this.release()
          } catch (cleanup) {
            throw new AggregateError([error, cleanup], 'BingoX: aggregate rollback failed')
          }
        } else {
          // A selector failed after reconciliation. Drop any stale group map,
          // but retain the queue and subscriptions needed to retry that row.
          this.result = undefined as R
          this.structural = true
        }
        throw error
      } finally {
        this.reading = this.pending = false
        if (this.stopped) this.release()
      }
    }
    return this.result
  }

  private release() {
    this.result = undefined as R
    this.sequence = []
    this.dirty = []
    this.prune(true)
  }

  override stop() {
    if (this.stopped) return
    try {
      super.stop()
    } finally {
      // A source or selector can dispose its own root. Complete that read
      // before releasing the snapshot and any subscriptions acquired later.
      if (!this.reading) this.release()
    }
  }
}

function macro(): never {
  throw new Error('BingoX: use a component-level const in JSX or call .track() in TypeScript')
}

export function sumBy<T>(_rows: readonly T[], _select: (item: T) => number): number {
  return macro()
}
sumBy.track = <T>(rows: () => readonly T[], select: (item: T) => number): ReadonlySignal<number> =>
  new Aggregate(rows, select, 'sum')

export function avgBy<T>(_rows: readonly T[], _select: (item: T) => number): number {
  return macro()
}
avgBy.track = <T>(rows: () => readonly T[], select: (item: T) => number): ReadonlySignal<number> =>
  new Aggregate(rows, select, 'average')

export function countBy<T>(_rows: readonly T[], _select: (item: T) => boolean): number {
  return macro()
}
countBy.track = <T>(
  rows: () => readonly T[],
  select: (item: T) => boolean,
): ReadonlySignal<number> => new Aggregate(rows, select, 'count')

export function groupBy<T, K>(
  _rows: readonly T[],
  _select: (item: T) => K,
): ReadonlyMap<K, readonly T[]> {
  return macro()
}
groupBy.track = <T, K>(
  rows: () => readonly T[],
  select: (item: T) => K,
): ReadonlySignal<ReadonlyMap<K, readonly T[]>> => new Aggregate(rows, select, 'group')
