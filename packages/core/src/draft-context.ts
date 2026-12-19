import { scopeContext, type Signal } from './index.js'

// Only the compiler and the optional draft-aware entries use this field.
// Keep the public provider contract compatible with 1.1.
type DraftFrame = NonNullable<ReturnType<typeof scopeContext>> & {
  remember?(name: string, cell: Signal<unknown>): void
}

export const draftContext = scopeContext as (frame?: DraftFrame | null) => DraftFrame | undefined

// An acknowledgement must be current in both the editor and its form.
// Keep the relationship private and avoid retaining released form owners.
export const formTickets = new WeakMap<object, (snapshot: object) => boolean>()
