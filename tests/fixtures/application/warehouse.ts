import { effect, onCleanup, signal } from 'bingox'
import { createContext } from 'bingox/components'
import { createStore } from '@bingox/store'

export const Zone = createContext('Unassigned')
export const stock = createStore({ name: 'Notebook', edits: 0 })

// Only retain counters. A stale subscriber would observe the next pulse on the dashboard.
export const audit = { layouts: 0, rows: 0, editors: 0, cleanups: 0, notifications: 0 }
export const pulse = signal(0)
export function track(kind: 'layouts' | 'rows' | 'editors') {
  audit[kind]++
  onCleanup(() => audit.cleanups++)
  if (kind === 'editors')
    effect(() => {
      void pulse.value
      audit.notifications++
    })
}
