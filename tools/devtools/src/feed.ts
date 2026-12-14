import { onCleanup, signal } from '@bingo/core'

type Connection = { id: number; scope: string }
export type Entry = {
  rootId?: number
  id: number
  kind: 'state' | 'computed' | 'dom'
  scope: string
  name: string
  before: string
  after: string
  inputs: string[]
}
type Snapshot = { session: string; entries: Entry[]; roots: Connection[]; totalRoots: number }
type Status = 'Disconnected' | 'Invalid snapshot' | 'Live'
type InspectedWindow = {
  eval(
    expression: 'globalThis.__BINGO_DEVTOOLS__?.()',
    callback: (value: unknown, exception?: unknown) => void,
  ): void
}

declare global {
  interface Window {
    chrome?: { devtools?: { inspectedWindow?: InspectedWindow } }
    bingoPanelVisible?: boolean
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 160
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}

// Treat the inspected page as untrusted. Copy only known, bounded primitives.
// The journal is newest first, so the order check also rejects duplicate IDs.
function parse(value: unknown): Snapshot | undefined {
  if (
    !record(value) ||
    value.version !== 1 ||
    !text(value.session) ||
    !value.session ||
    !Array.isArray(value.entries) ||
    value.entries.length > 100
  )
    return
  const roots: Connection[] = []
  const names = new Map<number, string>()
  const legacy = value.roots === undefined && value.totalRoots === undefined
  if (!legacy) {
    if (!Array.isArray(value.roots) || value.roots.length > 100) return
    for (const root of value.roots) {
      if (!record(root) || !positive(root.id) || !text(root.scope) || names.has(root.id)) return
      names.set(root.id, root.scope)
      roots.push({ id: root.id, scope: root.scope })
    }
  }
  const totalRoots = value.totalRoots === undefined ? roots.length : value.totalRoots
  if (
    !Number.isSafeInteger(totalRoots) ||
    typeof totalRoots !== 'number' ||
    Math.min(totalRoots, 100) !== roots.length
  )
    return
  const entries: Entry[] = []
  let previous = Infinity
  for (const raw of value.entries) {
    if (!record(raw)) return
    const { id, kind, scope, name, before, after, inputs, rootId } = raw
    if (rootId !== undefined && !positive(rootId)) return
    if (legacy ? rootId !== undefined : rootId === undefined || names.get(rootId) !== scope) return
    if (
      !positive(id) ||
      id >= previous ||
      (kind !== 'state' && kind !== 'computed' && kind !== 'dom') ||
      !text(scope) ||
      !text(name) ||
      !text(before) ||
      !text(after) ||
      !Array.isArray(inputs) ||
      inputs.length > 32
    )
      return
    const dependencies = Array.from(inputs)
    if (!dependencies.every(text)) return
    previous = id
    entries.push({ id, kind, rootId, scope, name, before, after, inputs: dependencies })
  }
  return { session: value.session, entries, roots, totalRoots }
}

function unchanged(a: Entry, b: Entry) {
  return (
    a.id === b.id &&
    a.rootId === b.rootId &&
    a.scope === b.scope &&
    a.kind === b.kind &&
    a.name === b.name &&
    a.before === b.before &&
    a.after === b.after &&
    a.inputs.length === b.inputs.length &&
    a.inputs.every((v, i) => v === b.inputs[i])
  )
}

export function createFeed() {
  const roots = signal<Connection[]>([])
  const totalRoots = signal(0)
  const root = signal(0)
  const entries = signal<Entry[]>([])
  const selected = signal<number | null>(null)
  const status = signal<Status>('Disconnected')
  const paused = signal(false)
  let timer: number | undefined
  let generation = 0
  let session = ''
  let cleared = 0

  function choose(id: number) {
    if (
      id &&
      selected.value !== null &&
      !entries.value.some((e) => e.id === selected.value && e.rootId === id)
    )
      selected.value = null
    root.value = id
  }

  function receive(raw: unknown, failed?: unknown) {
    const snapshot = !failed && parse(raw)
    if (!snapshot) {
      status.value = failed || raw == null ? 'Disconnected' : 'Invalid snapshot'
      if (entries.value.length) entries.value = []
      if (roots.value.length) roots.value = []
      totalRoots.value = 0
      choose(0)
      selected.value = null
      return
    }
    status.value = 'Live'
    const sameSession = session === snapshot.session
    if (!sameSession) {
      session = snapshot.session
      cleared = 0
      selected.value = null
    }
    // An idle owner can appear or disappear without changing the event sequence.
    if (
      !sameSession ||
      roots.value.length !== snapshot.roots.length ||
      snapshot.roots.some((r, i) => r.id !== roots.value[i].id || r.scope !== roots.value[i].scope)
    )
      roots.value = snapshot.roots
    totalRoots.value = snapshot.totalRoots
    if (!sameSession || !snapshot.roots.some((r) => r.id === root.value)) choose(0)
    const visibleEntries = snapshot.entries.filter((entry) => entry.id > cleared)
    if (
      sameSession &&
      visibleEntries.length === entries.value.length &&
      visibleEntries.every((entry, i) => unchanged(entry, entries.value[i]))
    )
      return
    // Reuse identical rows so new arrivals preserve the inspector scroll position.
    const previous = sameSession ? new Map(entries.value.map((e) => [e.id, e])) : undefined
    const fresh = visibleEntries.map((entry) => {
      const old = previous?.get(entry.id)
      return old && unchanged(entry, old) ? old : entry
    })
    if (fresh.length || entries.value.length) entries.value = fresh
    if (selected.value !== null && !fresh.some((entry) => entry.id === selected.value))
      selected.value = null
  }

  const visible = () => !paused.value && !document.hidden && window.bingoPanelVisible !== false
  function refresh() {
    const request = ++generation
    window.clearTimeout(timer)
    if (!visible()) return

    // An older callback must not overwrite a pause, navigation or panel hide.
    function finish(value: unknown, exception?: unknown) {
      if (request !== generation || !visible()) return
      generation++
      window.clearTimeout(timer)
      receive(value, exception)
      timer = window.setTimeout(refresh, 750)
    }
    const page = window.chrome?.devtools?.inspectedWindow
    if (!page) return finish(undefined)
    timer = window.setTimeout(() => finish(undefined), 3000)
    try {
      page.eval('globalThis.__BINGO_DEVTOOLS__?.()', finish)
    } catch {
      finish(undefined)
    }
  }

  function toggle() {
    paused.value = !paused.value
    refresh()
  }

  function clear() {
    cleared = entries.value[0]?.id ?? cleared
    entries.value = []
    selected.value = null
  }

  document.addEventListener('visibilitychange', refresh)
  window.addEventListener('bingo-visibility', refresh)
  onCleanup(() => {
    generation++
    window.clearTimeout(timer)
    document.removeEventListener('visibilitychange', refresh)
    window.removeEventListener('bingo-visibility', refresh)
  })
  refresh()
  return { entries, roots, totalRoots, root, choose, selected, status, paused, toggle, clear }
}
