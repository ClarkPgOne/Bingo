import { Dependency, Reaction, untrack, type ReadonlySignal } from './index.js'

// Invalidation is synchronous. Only a read of the result executes dirty selectors.
class Item<T, V> extends Reaction {
  count = 0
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
    this.mark(this)
  }
}

// Map uses SameValueZero, while a selector can distinguish -0 and +0.
const negativeZero = Symbol()

class Aggregate<T, V, R> extends Reaction implements ReadonlySignal<R> {
  private dependency = new Dependency()
  private rows = new Map<T | typeof negativeZero, Item<T, V>>()
  private dirty = new Set<Item<T, V>>()
  private structural = true
  private reading = false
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

  private mark = (entry: Item<T, V>) => {
    this.dirty.add(entry)
    this.dependency.notify()
  }

  override invalidate() {
    this.structural = true
    this.dependency.notify()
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
        this.dirty.add(entry)
      }
      entry.count++
      sequence.push(entry)
    }
    for (const [key, entry] of this.rows) {
      if (entry.count) continue
      this.dirty.delete(entry)
      entry.stop()
      this.rows.delete(key)
    }
    this.sequence = sequence
    this.structural = false
  }

  private amount(value: V) {
    return this.kind === 'count' ? Number(Boolean(value)) : Number(value)
  }

  // Delta arithmetic is exact only within the safe integer range. Preserve array
  // order for fractional numbers, non-finite values and large cancelling sums.
  private accumulate(value: number, count: number) {
    this.total += value * count
    this.magnitude += Math.abs(value) * count
    if (!Number.isSafeInteger(value) || !Number.isSafeInteger(this.magnitude)) this.ordered = true
  }

  private refresh(): R {
    const rebuild = this.structural || this.ordered
    if (this.structural) this.run(true)
    for (const entry of this.dirty) {
      const previous = entry.value
      entry.run(true)
      this.dirty.delete(entry)
      if (!rebuild && this.kind !== 'group') {
        this.accumulate(this.amount(previous), -entry.count)
        this.accumulate(this.amount(entry.value), entry.count)
      }
    }
    if (this.kind === 'group') {
      const groups = new Map<V, T[]>()
      this.sequence.forEach(({ item, value: key }) => {
        const group = groups.get(key)
        if (group) group.push(item)
        else groups.set(key, [item])
      })
      return groups as R
    }
    if (rebuild) {
      this.total = this.magnitude = 0
      this.ordered = false
      for (const entry of this.rows.values()) this.accumulate(this.amount(entry.value), entry.count)
    }
    if (this.ordered) {
      this.total = this.sequence.reduce((sum, entry) => sum + this.amount(entry.value), 0)
    }
    return (this.kind === 'average' ? this.total / this.sequence.length : this.total) as R
  }

  get value(): R {
    if (this.reading) throw new Error('BingoX: circular aggregate')
    if (this.stopped) {
      // Match computed() after disposal without reattaching to a live owner.
      const once = new Aggregate<T, V, R>(this.source, this.select, this.kind, false)
      try {
        return untrack(() => once.value)
      } finally {
        once.stop()
      }
    }
    this.dependency.track()
    if (this.structural || this.dirty.size) {
      this.reading = true
      try {
        this.result = untrack(() => this.refresh())
      } catch (error) {
        this.structural = true
        throw error
      } finally {
        this.reading = false
      }
    }
    return this.result
  }
  override stop() {
    for (const entry of this.rows.values()) entry.stop()
    this.result = undefined as R
    this.sequence = []
    this.rows.clear()
    this.dirty.clear()
    super.stop()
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
