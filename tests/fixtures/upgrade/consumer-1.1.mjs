import assert from 'node:assert/strict'
import { createRoot } from 'bingox'
import { createContext, createRef, traceContext } from 'bingox/components'
import { ErrorBoundary } from 'bingox/errors'

assert.equal(typeof ErrorBoundary, 'function')
assert.equal(createRef().current, null)

const Price = createContext(0)
const seen = []
const dispose = createRoot((stop) => {
  traceContext(({ kind }) => seen.push(kind))
  Price.provide(5)
  createRoot(() => {
    Price.provide(4)
    assert.equal(Price.use(), 4)
  })
  assert.equal(Price.use(), 5)
  return stop
})
dispose()
assert.deepEqual(seen, ['provide', 'provide', 'consume', 'consume'])
assert.equal(Price.use(), 0)
