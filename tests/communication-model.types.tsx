// Type-only fixtures. Invalid JSX must never reach the runtime compiler.
import type { Child } from 'bingox'
import {
  createContext,
  provide,
  inject,
  createRef,
  emit,
  Slot,
  type EventProps,
  type Slots,
  type WithRef,
} from 'bingox/components'

interface WidgetProps {
  label: string
  value: string
  onUpdateValue: (value: string) => void
  visible: boolean
  onUpdateVisible?: (visible: boolean) => void
  ref?: (instance: { focus(): void } | null) => void
}

declare function Widget(props: WidgetProps): Child
declare function Generic<T>(props: {
  value: T
  onUpdateValue: (value: T) => void
  read: (value: T) => void
}): Child
declare function Plain(): Child
declare function One(props: { title: string }): Child
declare function Inconsistent(props: {
  name: string
  onUpdateName?: (value: number) => void
}): Child

let text = 'text'
let open = true
const object = { current: null }
;<Plain ref={object} />
;<Generic bind:value={text} read={(value) => value.toUpperCase()} />
;<One title={text} ref={(value) => (object.current = value)} />
;<Widget label="A" bind:value={text} bind:visible={open} />
;<Widget label="B" value={text} onUpdateValue={(next) => next.toUpperCase()} bind:visible={open} />
;<Widget label="C" bind:value={text} visible={open} />
;<Widget label="D" value={text} onUpdateValue={(next) => next.toUpperCase()} visible={open} />
;<Widget
  label="E"
  bind:value={text}
  bind:visible={open}
  ref={(instance) => {
    instance?.focus()
    // @ts-expect-error Explicit component handles do not expose arbitrary methods.
    instance?.unknown()
  }}
/>
// @ts-expect-error A model must match its prop type.
;<Widget label="F" bind:value={open} bind:visible={open} />
// @ts-expect-error The ordinary label prop is still required.
;<Widget bind:value={text} bind:visible={open} />
// @ts-expect-error The second model is required even if its update event is optional.
;<Widget label="G" bind:value={text} />
// @ts-expect-error A model supplies its own setter.
;<Widget label="H" bind:value={text} onUpdateValue={() => {}} bind:visible={open} />
// @ts-expect-error A model supplies its own getter.
;<Widget label="I" bind:value={text} value="A" bind:visible={open} />
// @ts-expect-error A component must declare a matching onUpdate callback to accept a model.
;<One bind:title={text} />
// @ts-expect-error Mismatched callback payloads cannot be used for model shorthand.
;<Inconsistent bind:name={text} />

type Events = { save: [id: number, name: string]; cancel: []; 'update:visible': [visible: boolean] }
const events: EventProps<Events> = {
  onSave: (id, name) => name.slice(id),
  onUpdateVisible: (flag) => !flag,
}
emit<Events>('save', 5, 'test')
emit<Events>('cancel')
// @ts-expect-error The listener's second argument is missing.
emit<Events>('save', 5)
// @ts-expect-error A listener must be part of the declared event map.
emit<Events>('submit')
const token = createContext(1)
const result: number = inject(token)
provide(token, result)
// @ts-expect-error A typed context accepts only its own value type.
provide(token, 'text')
declare function Edit(props: WithRef<{ reset(): void }>): Child
;<Edit ref={createRef<{ reset(): void }>()} />
// @ts-expect-error A typed ref must expose the handle shape.
;<Edit ref={createRef<{ focus(): void }>()} />
declare const content: Slots<'footer', number>
;<Slot slots={content} name="footer" data={42} />
// @ts-expect-error The numeric scoped slot requires the matching data.
;<Slot slots={content} name="footer" data="missing" />
