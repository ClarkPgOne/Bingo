import { onCleanup } from './index.js'
import type { TraceEvent } from './debug.js'

type Event = Omit<TraceEvent, 'kind'> & { kind: TraceEvent['kind'] | 'dom' }
type Entry = Event & { id: number; rootId: number; scope: string }
type RecordEvent = (event: Event) => void

interface Page {
  __BINGO_DEVTOOLS__?: () => {
    version: 1
    session: string
    entries: Entry[]
    roots: { id: number; scope: string }[]
    totalRoots: number
  }
}
const cap = (s: string) => (s.length <= 160 ? s : s.slice(0, 159) + '…')
const limit = 100

function createJournal(page: Page) {
  let entries: Entry[] = []
  const names = new Map<number, string>()
  let nextRoot = 0
  let sequence = 0
  const session = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2)
  const snapshot = () => {
    // Include every retained event's owner, then fill open slots with idle connections.
    const ids = new Set(entries.map((entry) => entry.rootId))
    for (const id of names.keys()) {
      if (ids.size === limit) break
      ids.add(id)
    }
    return {
      version: 1 as const,
      session,
      roots: [...ids].sort((a, b) => a - b).map((id) => ({ id, scope: names.get(id)! })),
      totalRoots: names.size,
      entries: entries.map((e) => ({ ...e, inputs: [...e.inputs] })),
    }
  }
  Object.defineProperty(page, '__BINGO_DEVTOOLS__', { configurable: true, value: snapshot })
  return {
    connect(scope: string) {
      names.set(++nextRoot, cap(scope))
      return nextRoot
    },
    add(rootId: number, event: Event, values: boolean) {
      entries.unshift({
        id: ++sequence,
        rootId,
        scope: names.get(rootId)!,
        name: cap(event.name),
        kind: event.kind,
        before: values ? cap(event.before) : '[hidden]',
        after: values ? cap(event.after) : '[hidden]',
        inputs: event.inputs.slice(0, 32).map(cap),
      })
      if (entries.length > limit) entries.pop()
    },
    release(rootId: number) {
      entries = entries.filter((entry) => entry.rootId !== rootId)
      names.delete(rootId)
      if (names.size) return
      const hook = Object.getOwnPropertyDescriptor(page, '__BINGO_DEVTOOLS__')
      if (hook?.configurable && hook.value === snapshot) delete page.__BINGO_DEVTOOLS__
      active = undefined
    },
  }
}

let active: ReturnType<typeof createJournal> | undefined

/**
 * Create an opt-in sink inside a development root. Pass it to trace().
 * Page scripts can read connected scope names even before the first event.
 * Values are hidden by default.
 */
export function connectDevtools(scope: string, options: { values?: boolean } = {}): RecordEvent {
  if (typeof window === 'undefined') return () => {}
  const page = window as Page
  if (!active && '__BINGO_DEVTOOLS__' in page) return () => {}
  let journal: typeof active
  onCleanup(() => {
    journal?.release(rootId)
    journal = undefined
  })
  journal = active ??= createJournal(page)
  const rootId = journal.connect(scope)
  const values = options.values === true
  return (event) => journal?.add(rootId, event, values)
}
