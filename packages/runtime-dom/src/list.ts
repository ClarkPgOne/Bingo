import {
  disposeTask,
  reportErrors,
  Scope,
  effect,
  onCleanup,
  signal,
  untrack,
  type Signal,
} from '@bingox/reactivity'
import { Binding, Block, fragment, type Child } from './children.js'
import { element } from './index.js'

export interface ForProps<T> {
  each: readonly T[]
  by: (item: T) => PropertyKey
  children: (item: () => T, index: () => number) => Child
}

interface Entry<T> {
  key?: PropertyKey
  first: Node
  last?: Node
  position: number
  update(value: T, index: number): void
  stop(): void
}
type Projection<T> = {
  tag: string
  attrs?: Record<string, string | boolean> | null
  read: (value: T, index: number) => Child
  indexed?: boolean
}

// The row itself is the binding. Its read function and static attributes are shared by all rows.
class ProjectedRow<T> extends Binding<Projection<T>> implements Entry<T> {
  declare first: Node
  declare position: number
  declare input: T
  declare protected reader: Projection<T>
  constructor(value: T, position: number, spec: Projection<T>) {
    super(spec, value, false)
    this.position = position
    this.first = spec.attrs ? element(spec.tag, spec.attrs, []) : document.createElement(spec.tag)
    this.insert(this.first)
  }
  protected execute() {
    return this.renderValue(this.reader.read(this.input, this.position))
  }
  update(value: T, index: number) {
    if (
      !Object.is(this.input, value) ||
      (this.reader.indexed && this.position >= 0 && index !== this.position)
    ) {
      this.input = value
      this.invalidate()
    }
  }
}

class Row<T> extends Scope implements Entry<T> {
  declare first: Node
  declare last?: Node
  declare position: number
  #item: Signal<T>
  #index?: Signal<number>
  constructor(item: T, index: number, render: ForProps<T>['children']) {
    super()
    this.position = index
    this.#item = signal(item)
    const content = this.setup(() =>
      render(
        () => this.#item.value,
        () => (this.#index ??= signal(this.position)).value,
      ),
    )
    if (content instanceof Node && content.nodeType !== 11) {
      this.first = content
    } else {
      this.first = document.createComment('')
      this.last = document.createComment('')
      this.setup(() => fragment([this.first, content, this.last]))
    }
  }
  update(value: T, index: number) {
    this.#item.value = value
    if (this.#index) this.#index.value = index
  }
  stop() {
    this.clear()
  }
}

function move<T>(row: Entry<T>, before?: Node) {
  if (before && row.last?.nextSibling === before) return
  let current: Node | null = row.first
  while (current) {
    const next: Node | null = row.last && current !== row.last ? current.nextSibling : null
    if (before) before.parentNode!.insertBefore(current, before)
    else current.parentNode?.removeChild(current)
    current = next
  }
}

// Keep the longest increasing subsequence of surviving rows in place.
// Inserted rows have position -1 and never participate in the subsequence.
function stationary<T>(next: Entry<T>[], seen: Uint8Array) {
  const tails: number[] = []
  const prev: (number | undefined)[] = []
  for (const { position } of next) {
    if (position < 0) continue
    let lo = 0,
      hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (tails[mid] < position) lo = mid + 1
      else hi = mid
    }
    prev[position] = tails[lo - 1]
    tails[lo] = position
  }
  // Reuse the "seen" table. 0 is absent, 1 survives, 2 can stay in place.
  for (let i = tails.at(-1); i !== undefined; i = prev[i]) seen[i] = 2
}

type Source<T> = Pick<ForProps<T>, 'each' | 'by'> & {
  children: ForProps<T>['children'] | Projection<T>['read']
}

export function For<T>(props: ForProps<T>): DocumentFragment {
  return fragment([listBlock(props)])
}

/** Called for a direct JSX child of an HTML element, never for user-defined components named For. */
export function listBlock<T>(
  props: Source<T>,
  tag?: string,
  attrs?: Projection<T>['attrs'],
  indexed?: boolean,
) {
  return new Block((parent, before) => {
    const read = props.children
    const spec = tag && { tag, attrs, indexed, read: read as Projection<T>['read'] }
    const tail = document.createComment('')
    // Sequential integer IDs fit a compact array. Migrate once to a Map if the key space changes.
    const rows = new Map<PropertyKey, Entry<T>>()
    // A new map is already in display order. Reuse the first update's validated
    // row array on later passes, so a list that only edits text never retains one.
    let order: Entry<T>[] | undefined
    let packed: Entry<T>[] | undefined
    let base: number
    // On the first out-of-range key, migrate the original rows, including any
    // already matched prefix. Keep using the same seen table for rollback.
    function promote(current: Entry<T>[]) {
      for (const row of current) {
        row.key = base++
        rows.set(row.key, row)
      }
      packed = undefined
    }
    function clear(remove = false, errors: unknown[] = []) {
      for (const row of packed ?? rows.values()) {
        if (!row) break // The packed array can be partially filled after an exception.
        disposeTask(row, errors)
        if (remove) move(row)
      }
      rows.clear()
      order = undefined
      packed = undefined
      reportErrors(errors)
    }
    onCleanup(clear)
    effect(() => {
      const items = props.each
      const getKey = props.by
      const keys = items.map((item) => getKey(item))
      untrack(() => {
        const length = items.length
        // The old order is dense even for sparse keys. One temporary byte per
        // previous index avoids a permanent marker on every mounted row.
        const seen = new Uint8Array(packed?.length ?? rows.size)
        const fresh = !seen.length
        const host = tail.parentNode
        // Refills use the existing tail. First mounts use the enclosing anchor.
        const target = host ?? parent
        const anchorNode = host ? tail : before
        if (fresh) {
          base = keys[0] as number
          if (
            Number.isSafeInteger(base) &&
            Number.isSafeInteger(base + length) &&
            keys.every((key, i) => key === base + i)
          )
            packed = new Array(length)
        } else if (packed && length !== packed.length) {
          promote(packed)
        }
        const failures: unknown[] = []
        const next: Entry<T>[] = fresh ? (packed ?? []) : new Array(length)
        const cursor = !fresh && !packed && !order ? rows.values() : undefined
        let reordered = false,
          displaced = 0,
          previous = -1
        try {
          for (let i = 0; i < length; i++) {
            const key = keys[i]
            // Sequential keys are unique on the first pass. Sparse keys still
            // need a map lookup to detect duplicates during setup.
            let row: Entry<T> | undefined
            if (!packed) {
              // Both the iterator and the cached order are hints. A mismatch, a
              // late promotion or NaN falls back to the map. Always check seen.
              const prior = order ? order[i] : cursor?.next().value
              row = prior && prior.key === key ? prior : rows.get(key)
            } else if (!fresh) {
              // Validate while looking up the row. An invalid dense key cannot
              // match a row in the old array, so it starts a new map entry.
              if (
                Number.isInteger(key) &&
                (key as number) >= base &&
                (key as number) < base + length
              )
                row = packed[(key as number) - base]
              else promote(packed)
            }
            if (!row) {
              row = spec
                ? new ProjectedRow(items[i], i, spec)
                : new Row(items[i], i, read as ForProps<T>['children'])
              if (!packed) {
                row.key = key
                rows.set(key, row)
              }
              // Fresh rows can be inserted immediately, including a fragment row
              // between existing siblings when a list is refilled after being empty.
              if (fresh) {
                if (packed) packed[i] = row
                target.insertBefore(row.last ? row.first.parentNode! : row.first, anchorNode)
                continue
              }
              row.position = -1
            } else {
              const position = row.position
              // Only an unseen old row has a zero slot. Fresh and tentative rows
              // are outside the table, so reusing their keys also fails this check.
              if (seen[position] !== 0) throw new Error('BingoX: duplicate key in <For>')
              seen[position] = 1
              if (position !== i) displaced++
              reordered ||= position < previous
              previous = position
            }
            next[i] = row
          }
          if (fresh) {
            if (!host) parent.insertBefore(tail, before)
            return
          }
          // Failed validation leaves the last committed order intact.
          if (!packed) order = length ? next : undefined
        } catch (error) {
          failures.push(error)
          if (fresh) clear(true, failures)
          // Tentative entries have negative positions. Scan only on failure to
          // avoid allocating a separate log of insertions on every update.
          for (const [key, row] of rows)
            if (row.position < 0) {
              rows.delete(key)
              disposeTask(row, failures)
            }
          reportErrors(failures)
        }
        // Packed lists have an empty map. Otherwise it holds the union of
        // previous and current keys, so a larger map implies a key change.
        const swap = displaced === 2 && seen.length === length && rows.size <= length
        if (reordered && !swap) stationary(next, seen)
        // Finish assigning dense positions even when user teardown throws.
        if (rows.size > length)
          for (const [key, row] of rows) {
            // New entries have position -1, outside the previous order.
            if (seen[row.position] === 0) {
              rows.delete(key)
              disposeTask(row, failures)
              move(row)
            }
          }
        let anchor: Node = tail
        for (let i = length; i;) {
          i--
          const row = next[i]
          const position = row.position
          // A pure swap preserves the key set, so both displaced rows already exist.
          if (swap ? position !== i : position < 0 || (reordered && seen[position] !== 2))
            move(row, anchor)
          row.update(items[i], i)
          row.position = i
          anchor = row.first
        }
        reportErrors(failures)
      })
    })
  })
}
