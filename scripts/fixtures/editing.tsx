// Check the optional form and draft declarations together in a strict consumer.
import { createForm, type FormState } from 'bingox/forms'
import { useDraft, type DraftController } from 'bingox/memory'

type Fields = { units: number; note: string }

export function Editor() {
  let units = 2
  let note = ''
  const form: FormState<Fields> = createForm(
    () => ({ units, note }),
    (saved) => {
      units = saved.units
      note = saved.note
    },
  )
  const draft: DraftController = useDraft(form)
  const accept: () => boolean = draft.beginSave()
  const error: string | undefined = form.errors.units
  const edited: readonly (keyof Fields)[] = form.edited
  if (form.dirty && !form.pending && form.valid && form.validate()) form.markSaved(form.snapshot())
  // @ts-expect-error Only a declared field can receive an error.
  form.setError('unknown', 'Invalid')
  // @ts-expect-error Snapshots must match the form model.
  form.markSaved({ units: '3', note })
  return (
    <form ref={form.ref}>
      <input name="units" bind:number={units} />
      <input name="note" bind:value={note} />
      <button type="reset">Reset</button>
      <button type="button" onClick={() => draft.discard()}>
        Discard
      </button>
    </form>
  )
}
