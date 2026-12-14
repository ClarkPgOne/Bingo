import { effect, createRoot, flushSync } from '@bingo/core'
import { reactive } from '@bingo/store'
import { records, readRecord, writeRecord } from '../complex/model.js'

// Measure general reactive(), independently of DOM creation and data generation.
export function profile(groups) {
  const rows = Array.from({ length: groups }, () => records()).flat()
  const start = performance.now()
  const data = rows.map(reactive)
  const made = performance.now()
  const results = new Array(rows.length)
  const release = createRoot((stop) => {
    for (let i = 0; i < data.length; i++)
      effect(() => {
        results[i] = readRecord(data[i])
      })
    return stop
  })
  const subscribed = performance.now()
  if (results.some((value) => value !== '0')) throw Error('invalid initial read')
  writeRecord(data[0], '1')
  flushSync()
  if (results[0] !== '1' || results.at(-1) !== '0') throw Error('incorrect subscription')
  release()
  return {
    wrap: (made - start) / groups,
    subscribe: (subscribed - made) / groups,
    total: (subscribed - start) / groups,
  }
}
