import { onCleanup, signal } from 'bingox'
import { action } from 'bingox/async'
import { createForm } from 'bingox/forms'
import { Remember, remember, useDraft } from 'bingox/memory'
import { createRouter } from '@bingox/router'

type Values = { units: number; note: string }
type Session = {
  accepted: Map<string, Readonly<Values>>
  leave?: (signal: AbortSignal) => boolean | Promise<boolean>
}
type Decision = 'stay' | 'save' | 'discard'

function Panel(props: { id: string; session: Session }) {
  const id = props.id
  const session = props.session
  const initial = session.accepted.get(id) ?? { units: 1, note: '' }
  let note = remember(initial.note)
  let units = remember(initial.units)
  const form = createForm(
    () => ({ units, note }),
    (saved) => {
      units = saved.units
      note = saved.note
    },
    initial,
  )
  const draft = useDraft(form)
  const save = action(async function () {
    if (!form.validate()) return false
    const accept = draft.beginSave()
    const values = form.snapshot()
    const response = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, ...values }),
      signal: this.signal,
    })
    if (!response.ok) throw new Error('Save failed')
    if (!this.isCurrent() || !accept()) return false
    session.accepted.set(id, values)
    return !form.dirty
  })
  const asking = signal(false)
  const focus: { field?: HTMLElement; stay?: HTMLElement } = {}
  const prompt: { choose?: (result: Decision) => void } = {}
  function ask(abort: AbortSignal) {
    return new Promise<Decision>((resolve) => {
      const cancel = () => choose('stay')
      function choose(result: Decision) {
        if (prompt.choose !== choose) return
        abort.removeEventListener('abort', cancel)
        prompt.choose = undefined
        asking.value = false
        resolve(result)
      }
      prompt.choose = choose
      asking.value = true
      abort.addEventListener('abort', cancel, { once: true })
      queueMicrotask(() => focus.stay?.focus())
    })
  }
  async function leave(abort: AbortSignal) {
    if (save.pending) return false
    if (!form.dirty) return true
    const decision = await ask(abort)
    if (abort.aborted) return false
    if (decision === 'discard') {
      draft.discard()
      return true
    }
    if (decision === 'save' && (await save())) return true
    if (!abort.aborted) focus.field?.focus()
    return false
  }
  session.leave = leave
  onCleanup(() => {
    if (session.leave === leave) session.leave = undefined
    prompt.choose?.('stay')
  })

  return (
    <form
      ref={form.ref}
      onSubmit={(event) => {
        event.preventDefault()
        void save()
      }}
    >
      <label>
        Units
        <input
          name="units"
          min="1"
          step="1"
          bind:number={units}
          onFocus={(event) => {
            focus.field = event.currentTarget
          }}
        />
      </label>
      <label>
        Note
        <input
          name="note"
          bind:value={note}
          debounce={400}
          ref={(node) => {
            queueMicrotask(() => {
              if (node.isConnected) node.focus()
            })
          }}
          onFocus={(event) => {
            focus.field = event.currentTarget
          }}
        />
      </label>
      <output>{units * 5}</output>
      <span role="status">
        {save.pending ? 'Saving' : save.error ? 'Save failed' : form.dirty ? 'Edited' : 'Clean'}
      </span>
      <button type="submit" disabled={save.pending}>
        Save
      </button>
      <fieldset hidden={!asking.value}>
        <legend>Unsaved changes</legend>
        <button
          type="button"
          ref={(node) => {
            focus.stay = node
          }}
          onClick={() => prompt.choose?.('stay')}
        >
          Stay
        </button>
        <button type="button" onClick={() => prompt.choose?.('save')}>
          Save and leave
        </button>
        <button type="button" onClick={() => prompt.choose?.('discard')}>
          Discard
        </button>
      </fieldset>
    </form>
  )
}

export default function GuardedOrder() {
  // In a real app fetch accepted values for this account from the server.
  const session: Session = { accepted: new Map() }
  const router =
    typeof window === 'undefined'
      ? undefined
      : createRouter(
          { '/edit/:id': () => null },
          {
            mode: 'history',
            beforeEach: (_to, from, abort) => (from ? (session.leave?.(abort) ?? true) : true),
          },
        )
  const record = () => router?.path.split('/')[2] || 'A'
  return (
    <main>
      <h1>Order {record()}</h1>
      <button
        onClick={() => {
          void router?.navigate(record() === 'A' ? '/edit/B' : '/edit/A')
        }}
      >
        Switch record
      </button>
      <Remember account="North" id={record()} version={1} storage="session" ttl="30m">
        <Panel id={record()} session={session} />
      </Remember>
    </main>
  )
}
