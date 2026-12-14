// No DOM or proxy construction. Use the same JSX and public API for both builds.
import { createRoot, effect, flushSync, signal } from '@bingo/core'

export function sample(kind, count, passes) {
  const cells = Array.from({ length: count }, (_, i) => signal(i + 1))
  const output = new Int32Array(count)
  let cursor = 0
  function Reader() {
    return cells[cursor].value
  }

  let elapsed = 0
  const calls = kind === 'component'
  const stop = createRoot((dispose) => {
    if (calls) {
      // A component setup read must not subscribe its caller.
      effect(() => {
        const start = performance.now()
        for (let p = 0; p < passes; p++)
          for (cursor = 0; cursor < count; cursor++) output[cursor] += <Reader />
        elapsed = performance.now() - start
      })
    } else {
      const start = performance.now()
      for (let i = 0; i < count; i++)
        effect(() => {
          output[i] = cells[i].value
        })
      elapsed = performance.now() - start
    }
    return dispose
  })
  for (let i = 0; i < count; i++)
    if (output[i] !== (i + 1) * (calls ? passes : 1)) throw Error('Missing initial result')
  cells[0].value = -1
  flushSync()
  const expected = calls ? passes : -1
  if (output[0] !== expected || output[1] !== (calls ? 2 * passes : 2))
    throw Error('Unexpected subscription after setup')
  stop()
  cells[0].value = -2
  flushSync()
  if (output[0] !== expected) throw Error('Subscription survived disposal')
  return (elapsed * 1000) / (calls ? passes * count : count)
}
