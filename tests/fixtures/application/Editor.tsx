import type { RouteProps } from '@bingox/router'
import {
  createRef,
  emit,
  expose,
  Slot,
  type ModelProps,
  type Slots,
  type WithRef,
} from 'bingox/components'
import { stock, track, Zone } from './warehouse.js'

type Handle = { clear(): void }
type FieldProps = ModelProps<'value', string> &
  WithRef<Handle> & { slots: Slots<'preview', string> }

function Name({ value, slots }: FieldProps) {
  expose<Handle>({ clear: () => emit('update:value', '') })
  return (
    <label>
      Name
      <input id="name" value={value} onInput={(e) => emit('update:value', e.currentTarget.value)} />
      <Slot name="preview" slots={slots} data={value} />
    </label>
  )
}

function Note({ id }: { id: number }) {
  let note = ''
  return (
    <label>
      Location {id}
      <input bind:committed={note} />
      <small>{note}</small>
    </label>
  )
}

export default function Editor({ params }: RouteProps) {
  track('editors')
  const field = createRef<Handle>()
  const zone = Zone.use()
  let name = stock.state.name
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        stock.patch({ name, edits: stock.state.edits + 1 })
      }}
    >
      <Name
        bind:value={name}
        ref={field}
        slots={{
          preview: (value) => (
            <strong>
              {zone} / {params.id} / {value}
            </strong>
          ),
        }}
      />
      <button type="button" id="clear" onClick={() => field.current?.clear()}>
        Clear
      </button>
      <button id="save">Save</button>
      <fieldset>
        {Array.from({ length: 128 }, (_, id) => (
          <Note id={id} />
        ))}
      </fieldset>
    </form>
  )
}
