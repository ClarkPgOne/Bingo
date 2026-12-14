import { Scope, effect, onCleanup, signal, untrack, type Signal } from '@bingo/reactivity'
import { Binding, Block, fragment, type Child } from './children.js'
import { element } from './index.js'

export interface ForProps<T> {
  each: readonly T[]
  by: (item: T) => PropertyKey
  children: (item: () => T, index: () => number) => Child
}

interface Entry<T> {
  first: Node
  last: Node
  position: number
  seen: number
  update(value: T, index: number): void
  dispose(): void
}
type Projection<T> = {
  tag: string
  attrs: Record<string, string | boolean> | null
  read: (value: T, index: number) => Child
  indexed: boolean
}

// The row itself is the binding. Its read function and static attributes are shared by all rows.
class ProjectedRow<T> extends Binding implements Entry<T> {
  first: Node
  get last() {
    return this.first
  }
  constructor(
    private value: T,
    public position: number,
    public seen: number,
    private readonly spec: Projection<T>,
  ) {
    super(false)
    this.first = spec.attrs ? element(spec.tag, spec.attrs, []) : document.createElement(spec.tag)
    this.insert(this.first)
  }
  protected execute() {
    this.renderValue(this.spec.read(this.value, this.position))
  }
  update(value: T, index: number) {
    if (
      !Object.is(this.value, value) ||
      (this.spec.indexed && this.position >= 0 && index !== this.position)
    )
      this.invalidate()
    this.position = index
    this.value = value
  }
  dispose() {
    this.stop()
  }
}

class Row<T> extends Scope implements Entry<T> {
  first!: Node
  last!: Node
  position: number
  item: Signal<T>
  index?: Signal<number>
  constructor(
    item: T,
    index: number,
    public seen: number,
    render: ForProps<T>['children'],
  ) {
    super()
    this.position = index
    this.item = signal(item)
    const content = this.setup(() =>
      render(
        () => this.item.value,
        () => (this.index ??= signal(this.position)).value,
      ),
    )
    if (content instanceof Node && content.nodeType !== 11) {
      this.first = this.last = content
    } else {
      this.first = document.createComment('')
      this.last = document.createComment('')
      this.setup(() => fragment([this.first, content, this.last]))
    }
  }
  update(value: T, index: number) {
    this.item.value = value
    if (this.index && this.position !== index) this.index.value = index
    this.position = index
  }
  dispose() {
    this.clear()
  }
}

function move<T>(row: Entry<T>, before?: Node) {
  if (row.first === row.last) {
    if (before) before.parentNode!.insertBefore(row.first, before)
    else row.first.parentNode?.removeChild(row.first)
    return
  }
  if (before && row.last.nextSibling === before) return
  let current: Node | null = row.first
  while (current) {
    const next: Node | null = current.nextSibling
    if (before) before.parentNode!.insertBefore(current, before)
    else current.parentNode?.removeChild(current)
    if (current === row.last) break
    current = next
  }
}

// Keep the longest increasing subsequence of surviving rows in place.
// Inserted rows have position -1 and never participate in the subsequence.
function stationary(order: number[]) {
  const tails: number[] = []
  const prev: number[] = []
  for (let i = 0; i < order.length; i++) {
    if (order[i] < 0) continue
    let lo = 0,
      hi = tails.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (order[tails[mid]] < order[i]) lo = mid + 1
      else hi = mid
    }
    prev[i] = tails[lo - 1] ?? -1
    tails[lo] = i
  }
  const keep = new Set<number>()
  for (let i = tails[tails.length - 1]; i >= 0; i = prev[i]) keep.add(i)
  return keep
}

type Source<T> = Pick<ForProps<T>, 'each' | 'by'>
type RowFactory<T> = (item: T, index: number, pass: number) => Entry<T>

export function For<T>(props: ForProps<T>): DocumentFragment {
  const result = document.createDocumentFragment()
  mountList(result, null, props, regular(props))
  return result
}

function regular<T>(props: ForProps<T>): RowFactory<T> {
  const render = props.children
  return (item, i, pass) => new Row(item, i, pass, render)
}

/** Called for a direct JSX child of an HTML element, never for user-defined components named For. */
export function listBlock<T>(
  props: Source<T> & { children: ForProps<T>['children'] | Projection<T>['read'] },
  tag?: string,
  attrs: Projection<T>['attrs'] = null,
  indexed = false,
) {
  return new Block((parent, before) => {
    const spec = tag ? { tag, attrs, indexed, read: props.children as Projection<T>['read'] } : null
    const make: RowFactory<T> = spec
      ? (item, i, pass) => new ProjectedRow(item, i, pass, spec)
      : regular(props as ForProps<T>)
    mountList(parent, before, props, make)
  })
}

function mountList<T>(parent: Node, before: Node | null, props: Source<T>, make: RowFactory<T>) {
  const tail = document.createComment('for')
  // Sequential integer IDs fit a compact array. Migrate once to a Map if the key space changes.
  const rows = new Map<PropertyKey, Entry<T>>()
  let packed: Entry<T>[] | undefined
  let base = 0
  let generation = 0
  onCleanup(() => {
    const errors: unknown[] = []
    for (const row of packed ?? rows.values()) {
      try {
        row.dispose()
      } catch (error) {
        errors.push(error)
      }
    }
    rows.clear()
    packed = undefined
    if (errors.length) throw new AggregateError(errors, 'Bingo: list cleanup failed')
  })
  effect(() => {
    const items = props.each
    const getKey = props.by
    const keys = items.map((item) => getKey(item))
    untrack(() => {
      const pass = ++generation
      // Build a fresh list in order. No old-order array, move pass or intermediary fragment.
      if (!packed && !rows.size) {
        const initial = pass === 1
        const host = initial ? parent : tail.parentNode!
        const end = initial ? before : tail
        const start = keys[0]
        if (
          typeof start === 'number' &&
          Number.isSafeInteger(start) &&
          Number.isSafeInteger(start + keys.length) &&
          keys.every((key, i) => key === start + i)
        ) {
          base = start
          packed = []
        }
        try {
          for (let i = 0; i < items.length; i++) {
            const key = keys[i]
            if (!packed && rows.has(key)) throw new Error('Bingo: duplicate key in <For>')
            const row = make(items[i], i, pass)
            if (packed) packed.push(row)
            else rows.set(key, row)
            if (row.first === row.last) {
              if (end) host.insertBefore(row.first, end)
              else host.appendChild(row.first)
            } else {
              // A multi-node row starts in its own fragment.
              host.insertBefore(row.first.parentNode!, end)
            }
          }
          if (initial) host.insertBefore(tail, before)
        } catch (error) {
          for (const row of packed ?? rows.values()) {
            row.dispose()
            move(row)
          }
          packed = undefined
          rows.clear()
          throw error
        }
        return
      }
      if (
        packed &&
        (keys.length !== packed.length ||
          !keys.every(
            (key) =>
              typeof key === 'number' &&
              Number.isSafeInteger(key) &&
              key >= base &&
              key < base + keys.length,
          ))
      ) {
        for (let i = 0; i < packed.length; i++) rows.set(base + i, packed[i])
        packed = undefined
      }
      const added: PropertyKey[] = []
      const next: Entry<T>[] = new Array(items.length)
      let max = -1,
        reordered = false,
        displaced = 0
      try {
        for (let i = 0; i < items.length; i++) {
          const key = keys[i]
          let row = packed ? packed[(key as number) - base] : rows.get(key)
          if (row?.seen === pass) throw new Error('Bingo: duplicate key in <For>')
          if (!row) {
            row = make(items[i], i, pass)
            row.position = -1
            rows.set(key, row)
            added.push(key)
          } else {
            row.seen = pass
            if (row.position !== i) displaced++
            if (row.position < max) reordered = true
            else max = row.position
          }
          next[i] = row
        }
      } catch (error) {
        for (const key of added) {
          const row = rows.get(key)!
          rows.delete(key)
          row.dispose()
        }
        throw error
      }
      const swap =
        reordered &&
        displaced === 2 &&
        !added.length &&
        (packed !== undefined || rows.size === items.length)
      const keep = reordered && !swap ? stationary(next.map((row) => row.position)) : undefined
      if (!packed && rows.size !== items.length)
        for (const [key, row] of rows) {
          if (row.seen !== pass) {
            rows.delete(key)
            row.dispose()
            move(row)
          }
        }
      let anchor: Node = tail
      for (let i = items.length - 1; i >= 0; i--) {
        const row = next[i]
        if (row.position < 0 || (swap && row.position !== i) || (keep && !keep.has(i)))
          move(row, anchor)
        row.update(items[i], i)
        anchor = row.first
      }
    })
  })
}
