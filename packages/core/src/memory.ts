import { effect, memoryScope, onCleanup, untrack, type Child, type Signal } from './index.js'
import { inject, provide } from './components.js'

type Lifetime = number | `${number}${'ms' | 's' | 'm' | 'h' | 'd'}`
type StorageMode = 'memory' | 'session' | 'local'
export interface RememberOptions {
  key?: string
  validate?: (value: unknown) => boolean
  ttl?: Lifetime
  storage?: StorageMode
}
type Snapshot = { data: string; expires: number }
interface Settings {
  id: string
  storage: StorageMode
  ttl?: Lifetime
}
interface RememberProps extends Partial<Omit<Settings, 'id'>> {
  id: string
  children: Child
  include?: readonly string[]
  scroll?: boolean | string
}

const scopeKey = Symbol()
const memory = new Map<string, Snapshot>()
const inUse = new Map<string, Set<number>>()

function duration(value?: Lifetime) {
  if (value === undefined) return 0
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value
  const match = /^(\d+(?:\.\d+)?)(ms|s|m|h|d)$/.exec(String(value))
  const units: Record<string, number> = { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000 }
  if (!match || !Number(match[1])) throw new RangeError('BingoX: invalid remember lifetime')
  const ms = Number(match[1]) * units[match[2]]
  if (!Number.isFinite(ms)) throw new RangeError('BingoX: invalid remember lifetime')
  return ms
}

function slots(settings: Settings, name: string) {
  const { storage, id } = settings
  const ttl = duration(settings.ttl)
  const base = 'bingox:' + JSON.stringify([storage, id, name])
  // Concurrent instances get distinct slots. A stable explicit key is preferable
  // when rows can be reordered or independently mounted.
  const instances = inUse.get(base) ?? new Set<number>()
  inUse.set(base, instances)
  let index = instances.size
  if (instances.has(index)) {
    index = 0
    while (instances.has(index)) index++
  }
  const key = index ? base + ':' + index : base
  instances.add(index)
  onCleanup(() => {
    instances.delete(index)
    if (!instances.size) inUse.delete(base)
  })
  let target: Storage | undefined
  try {
    if (storage === 'local') target = window.localStorage
    if (storage === 'session') target = window.sessionStorage
  } catch {
    /* Storage can be disabled. Use this tab's memory. */
  }

  function load() {
    try {
      const item: Snapshot | null = target
        ? JSON.parse(target.getItem(key) ?? 'null')
        : (memory.get(key) ?? null)
      if (!item || !Number.isFinite(item.expires) || typeof item.data !== 'string') return
      const now = Date.now()
      if (
        (item.expires && item.expires <= now) ||
        (ttl && (!item.expires || item.expires > now + ttl))
      ) {
        if (target) target.removeItem(key)
        else memory.delete(key)
        return
      }
      return item.data
    } catch {
      return
    }
  }
  function save(data: string) {
    const snapshot = { data, expires: ttl ? Date.now() + ttl : 0 }
    if (target) {
      try {
        target.setItem(key, JSON.stringify(snapshot))
      } catch {
        /* Preserve live state if storage is full. */
      }
    } else {
      memory.delete(key)
      memory.set(key, snapshot)
      if (memory.size > 1024) memory.delete(memory.keys().next().value!)
    }
  }
  return { load, save }
}

// A snapshot is external input. Reject non-finite numbers and keys that
// would be unsafe to merge into ordinary objects, including inside arrays.
function snapshotValue(key: string, value: unknown) {
  if (
    key === '__proto__' ||
    key === 'prototype' ||
    key === 'constructor' ||
    (typeof value === 'number' && !Number.isFinite(value))
  )
    throw new TypeError('BingoX: invalid snapshot')
  return value
}

function matches(value: unknown, initial: unknown): boolean {
  if (initial === null || value === null) return initial === value
  if (typeof initial !== 'object') return typeof value === typeof initial
  if (Array.isArray(initial))
    return (
      Array.isArray(value) &&
      (!initial.length ||
        value.every((item, index) => matches(item, initial[index < initial.length ? index : 0])))
    )
  if (typeof value !== 'object' || Array.isArray(value)) return false
  return Object.entries(initial).every(
    ([key, sample]) =>
      Object.hasOwn(value, key) && matches((value as Record<string, unknown>)[key], sample),
  )
}

function serialize(value: unknown) {
  try {
    return JSON.stringify(value, snapshotValue)
  } catch {
    // Cycles, BigInt and throwing serializers must not prevent teardown.
    return undefined
  }
}

function restore<T>(
  cell: Signal<T>,
  settings: Settings,
  name: string,
  validate?: RememberOptions['validate'],
) {
  const slot = slots(settings, name)
  const initial = untrack(() => cell.value)
  const saved = slot.load()
  if (saved !== undefined) {
    try {
      const value: unknown = JSON.parse(saved, snapshotValue)
      if (untrack(() => (validate ? validate(value) : matches(value, initial))))
        cell.value = value as T
    } catch {
      /* Ignore malformed snapshots. */
    }
  }
  let last = untrack(() => serialize(cell.value))
  function persist() {
    const data = serialize(cell.value)
    if (data !== undefined && data !== last) {
      last = data
      slot.save(data)
    }
  }
  // A route can unmount synchronously before a scheduled write has flushed.
  onCleanup(persist)
  // In-memory snapshots are only consumed after unmount. Keep serialization
  // out of the per-input path, especially when the array feeds an aggregate.
  if (settings.storage !== 'memory') effect(persist)
  return cell
}

/** The compiler replaces a component-level let initializer with a scoped cell. */
export function remember<T>(_initial: T, _options?: RememberOptions): T {
  throw new Error('BingoX: use let field = remember(initial) in JSX')
}
remember.cell = <T>(cell: Signal<T>, key: string, options: RememberOptions = {}): Signal<T> => {
  if (typeof window === 'undefined') return cell
  const parent = inject<Settings>(scopeKey)
  return restore(
    cell,
    {
      id: parent?.id ?? '',
      storage: options.storage ?? parent?.storage ?? 'memory',
      ttl: options.ttl ?? parent?.ttl,
    },
    options.key ?? key,
    options.validate,
  )
}

function scrollPosition(settings: Settings, selector: boolean | string) {
  const slot = slots(settings, 'scroll')
  const target = () => (typeof selector === 'string' ? document.querySelector(selector) : window)
  const saved = slot.load()
  let frame: number | undefined
  if (saved && window.requestAnimationFrame) {
    try {
      const coords = JSON.parse(saved)
      if (Array.isArray(coords) && coords.length === 2 && coords.every(Number.isFinite))
        frame = window.requestAnimationFrame(() => target()?.scrollTo(coords[0], coords[1]))
    } catch {
      /* Ignore malformed snapshots. */
    }
  }
  let last = saved
  function capture() {
    const node = target()
    if (node)
      last = JSON.stringify(
        'scrollX' in node ? [node.scrollX, node.scrollY] : [node.scrollLeft, node.scrollTop],
      )
  }
  window.addEventListener('scroll', capture, true)
  onCleanup(() => {
    if (frame !== undefined) window.cancelAnimationFrame(frame)
    window.removeEventListener('scroll', capture, true)
    if (last !== undefined) slot.save(last)
  })
}

/** Capture primitive local state in the subtree. No mounted view is cached. */
export function Remember(props: RememberProps): Child {
  if (typeof window === 'undefined') return props.children
  const parent = inject<Settings>(scopeKey)
  // A scope change must dispose the old subtree and its pending writes
  // before any fields are read under the new identity.
  return () => {
    const settings = {
      id: JSON.stringify([parent?.id, props.id]),
      storage: props.storage ?? parent?.storage ?? 'memory',
      ttl: props.ttl ?? parent?.ttl,
    }
    const include = props.include
    const scroll = props.scroll
    // Capture the provider on a child reader. Conditional children must be
    // evaluated with tracking enabled, even when they return another reader.
    return untrack((view: RememberProps) => {
      provide(scopeKey, settings)
      provide(memoryScope, (name: string, cell: Signal<unknown>) => {
        if (
          include
            ? include.includes(name.slice(name.lastIndexOf(':') + 1))
            : settings.storage === 'memory'
        )
          restore(cell, settings, 'field:' + name)
      })
      if (scroll) scrollPosition(settings, scroll)
      return () => view.children
    }, props)
  }
}
