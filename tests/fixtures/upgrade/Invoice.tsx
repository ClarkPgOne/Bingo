import {
  createContext,
  createRef,
  emit,
  expose,
  type ModelProps,
  type WithRef,
} from 'bingox/components'
import { ErrorBoundary } from 'bingox/errors'

const Rate = createContext(0)
type QuantityHandle = { reset(): void }

function Quantity(props: ModelProps<'value', number> & WithRef<QuantityHandle>) {
  expose<QuantityHandle>({ reset: () => emit('update:value', 1) })
  return <button onClick={() => emit('update:value', props.value + 1)}>Increase quantity</button>
}

function quote(quantity: number, rate: number) {
  if (quantity > 2) throw new Error('Limit exceeded')
  return quantity * rate
}

function Preview(props: { quantity: number }) {
  const rate = Rate.use()
  const setRate = Rate.useSetter()
  return (
    <section>
      <p>Invoice total: {quote(props.quantity, rate)}</p>
      <button onClick={() => setRate(rate - 1)}>Discount</button>
    </section>
  )
}

function Editor() {
  let rate = 5
  let quantity = 1
  const picker = createRef<QuantityHandle>()
  Rate.provide(rate, (next) => {
    rate = next
  })
  return (
    <section>
      <Quantity ref={picker} bind:value={quantity} />
      <p>Quantity: {quantity}</p>
      <button onClick={() => picker.current?.reset()}>Reset quantity</button>
      <ErrorBoundary
        fallback={(error, retry) => <button onClick={retry}>Retry {String(error)}</button>}
      >
        <Preview quantity={quantity} />
      </ErrorBoundary>
    </section>
  )
}

function StandardRate() {
  const rate = Rate.use()
  return <p>Standard rate: {rate}</p>
}

// This exact source runs on published 1.1.0 and on the upgraded starter in both prop modes.
export function Invoice() {
  Rate.provide(9)
  return (
    <section>
      <Editor />
      <StandardRate />
    </section>
  )
}
