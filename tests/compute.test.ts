import { Reaction } from '@bingox/reactivity'
import { expect, it } from 'vitest'
import { createDependency, createRoot, effect, flushSync, onCleanup, signal } from 'bingox'
import { avgBy, countBy, groupBy, sumBy } from 'bingox/compute'

it('matches a complete 10,000-row calculation while reading only affected selectors', () => {
  createRoot((dispose) => {
    const original = Array.from({ length: 10_000 }, (_, id) => ({
      id,
      amount: signal((id % 29) - 14),
    }))
    type Row = (typeof original)[number]
    const rows = signal(original)
    const source = () => rows.value
    const calls = [0, 0, 0, 0]
    function measure<T>(index: number, read: (value: number) => T) {
      return (row: Row) => {
        calls[index]++
        return read(row.amount.value)
      }
    }
    const sum = sumBy.track(
      source,
      measure(0, (n) => n),
    )
    const avg = avgBy.track(
      source,
      measure(1, (n) => n),
    )
    const count = countBy.track(
      source,
      measure(2, (n) => n > 0),
    )
    const groups = groupBy.track(source, measure(3, Math.sign))

    function verify(affected: number) {
      const items = source()
      const total = items.reduce((value, row) => value + row.amount.value, 0)
      expect(sum.value).toBe(total)
      expect(avg.value).toBe(total / items.length)
      expect(count.value).toBe(items.filter((row) => row.amount.value > 0).length)
      const expected = new Map<number, Row[]>()
      for (const row of items) {
        const key = Math.sign(row.amount.value)
        if (!expected.has(key)) expected.set(key, [])
        expected.get(key)!.push(row)
      }
      const actual = groups.value
      expect([...actual.keys()]).toEqual([...expected.keys()])
      for (const [key, bucket] of expected) {
        const result = actual.get(key)!
        expect(result.length).toBe(bucket.length)
        expect(result.every((row, index) => row === bucket[index])).toBe(true)
      }
      expect(calls).toEqual([affected, affected, affected, affected])
      calls.fill(0)
    }

    verify(10_000)
    const first = original[0]
    const old = groups.value
    first.amount.value++
    verify(1)
    expect(groups.value).toBe(old)

    rows.value = [...original.slice(1).reverse(), first, first]
    verify(0)
    first.amount.value = 0.1
    first.amount.value = 0.2
    original[1].amount.value = 0.3
    verify(2)
    rows.value = [first, ...original.slice(1)]
    verify(0)
    first.amount.value = 5
    original[1].amount.value = 2
    verify(2)
    first.amount.value = -2
    verify(1)
    first.amount.value = 4
    rows.value = original.slice(1)
    verify(0)
    first.amount.value = 8
    verify(0)
    rows.value = []
    verify(0)
    dispose()
  })
})

it('coalesces shared invalidations and notifies consumers again after a failed read', () => {
  createRoot((dispose) => {
    const factor = signal(1)
    const rows = [1, 2, 3, 4]
    const total = sumBy.track(
      () => rows,
      (n) => {
        if (factor.value < 0) throw new Error('negative')
        return n * factor.value
      },
    )
    class Reader extends Reaction<number> {
      invalidations = 0
      protected execute() {
        return total.value
      }
      override invalidate() {
        this.invalidations++
      }
    }
    const reader = new Reader()
    expect(reader.start()).toBe(10)
    factor.value = 2
    factor.value = -1
    expect(reader.invalidations).toBe(1)
    expect(() => reader.run(true)).toThrow('negative')
    factor.value = 3
    expect(reader.invalidations).toBe(2)
    expect(total.value).toBe(30)
    dispose()
  })
})

it('detaches a removed row only after its final occurrence leaves the source', () => {
  createRoot((dispose) => {
    const row = createDependency()
    const source = signal([row, row])
    const total = sumBy.track(
      () => source.value,
      (item) => {
        item.track()
        return 3
      },
    )
    expect(total.value).toBe(6)
    source.value = [row]
    expect(total.value).toBe(3)
    expect(row.empty).toBe(false)
    source.value = []
    expect(total.value).toBe(0)
    expect(row.empty).toBe(true)
    dispose()
  })
})

it.each(['source', 'selector'])('releases late subscriptions after disposal in the %s', (phase) => {
  const input = createDependency()
  const row = createDependency()
  const total = createRoot((dispose) =>
    sumBy.track(
      () => {
        if (phase === 'source') dispose()
        input.track()
        return [1, 2]
      },
      (n) => {
        if (phase === 'selector') dispose()
        row.track()
        return n
      },
    ),
  )
  expect(total.value).toBe(3)
  expect(input.empty).toBe(true)
  expect(row.empty).toBe(true)
  expect(total.value).toBe(3)
  expect(input.empty).toBe(true)
  expect(row.empty).toBe(true)
})

it('releases other subscriptions if a row cleanup throws', () => {
  const source = createDependency()
  const row = createDependency()
  const stop = createRoot((dispose) => {
    const total = sumBy.track(
      () => {
        source.track()
        return [1, 2]
      },
      (n) => {
        row.track()
        if (n === 1)
          onCleanup(() => {
            throw new Error('cleanup')
          })
        return n
      },
    )
    expect(total.value).toBe(3)
    return dispose
  })
  expect(() => stop()).toThrow('cleanup')
  expect(source.empty).toBe(true)
  expect(row.empty).toBe(true)
})

it('unlinks a stale branch before reevaluating a dirty row', () => {
  createRoot((dispose) => {
    const enabled = signal(true)
    const discount = createDependency()
    const total = sumBy.track(
      () => [50],
      (amount) => {
        if (!enabled.value) return amount
        discount.track()
        return amount - 5
      },
    )
    expect(total.value).toBe(45)
    expect(discount.empty).toBe(false)
    enabled.value = false
    expect(discount.empty).toBe(true)
    expect(total.value).toBe(50)
    dispose()
  })
})

it('uses source order across unsafe cancellation, fractions, non-finite and integer values', () => {
  createRoot((dispose) => {
    const left = signal(1)
    const right = signal(-1)
    const middle = signal(1)
    const rows = signal([left, middle, right])
    const sum = sumBy.track(
      () => rows.value,
      (row) => row.value,
    )
    const avg = avgBy.track(
      () => rows.value,
      (row) => row.value,
    )
    function verify() {
      const total = rows.value.reduce((n, row) => n + row.value, 0)
      expect(sum.value).toBe(total)
      expect(avg.value).toBe(total / rows.value.length)
    }
    verify()
    left.value = Number.MAX_SAFE_INTEGER
    middle.value = 2
    right.value = -Number.MAX_SAFE_INTEGER
    verify()
    rows.value = [left, right, middle]
    verify()
    left.value = Infinity
    right.value = -Infinity
    verify()
    left.value = 0.1
    right.value = 0.3
    verify()
    left.value = 1
    right.value = -1
    verify()
    middle.value = 17
    verify()
    dispose()
  })
})

it('retries only unfinished selectors and drops removed rows from a failed batch', () => {
  createRoot((dispose) => {
    const source = [signal(1), signal(2), signal(3)]
    const rows = signal(source)
    const reads = [0, 0, 0]
    const total = sumBy.track(
      () => rows.value,
      (row) => {
        const index = source.indexOf(row)
        reads[index]++
        if (row.value < 0) throw new Error('invalid row')
        return row.value
      },
    )
    expect(total.value).toBe(6)
    source[0].value = 5
    source[1].value = -1
    source[2].value = 4
    expect(() => total.value).toThrow('invalid row')
    expect(reads).toEqual([2, 2, 1])
    source[1].value = 7
    source[1].value = 8
    rows.value = source.slice(0, 2)
    expect(total.value).toBe(13)
    expect(reads).toEqual([2, 3, 1])
    source[2].value = 12
    expect(total.value).toBe(13)
    expect(reads).toEqual([2, 3, 1])
    dispose()
  })
})

it.each(['source', 'element'])(
  'discards previous row subscriptions when reading the %s fails',
  (phase) => {
    createRoot((dispose) => {
      const previous = createDependency()
      const next = createDependency()
      const status = signal<'old' | 'broken' | 'ready'>('old')
      const failure = new Error('data unavailable')
      const total = sumBy.track(
        () => {
          if (status.value === 'old') return [previous]
          if (status.value === 'ready') return [next]
          if (phase === 'source') throw failure
          return Object.defineProperty([next, previous], 1, {
            get() {
              throw failure
            },
          })
        },
        (row) => {
          row.track()
          return row === previous ? 3 : 5
        },
      )
      const readings: number[] = []
      effect(() => {
        try {
          readings.push(total.value)
        } catch (error) {
          if (error !== failure) throw error
          readings.push(-1)
        }
      })
      status.value = 'broken'
      flushSync()
      expect(previous.empty).toBe(true)
      expect(next.empty).toBe(true)
      previous.notify()
      flushSync()
      status.value = 'ready'
      flushSync()
      expect(readings).toEqual([3, -1, 5])
      expect(next.empty).toBe(false)
      dispose()
      expect(next.empty).toBe(true)
    })
  },
)

it('reports both a failed source and failed cleanup while releasing every stale selector', () => {
  createRoot((dispose) => {
    const previous = [createDependency(), createDependency()]
    const phase = signal(0)
    const failure = new Error('bad source')
    const cleanup = new Error('bad cleanup')
    const total = sumBy.track(
      () => {
        if (phase.value === 1) throw failure
        return phase.value === 0 ? previous : []
      },
      (row) => {
        row.track()
        if (row === previous[0])
          onCleanup(() => {
            throw cleanup
          })
        return 2
      },
    )
    expect(total.value).toBe(4)
    phase.value = 1
    expect(() => total.value).toThrow(expect.objectContaining({ errors: [failure, cleanup] }))
    expect(previous.every((row) => row.empty)).toBe(true)
    phase.value = 2
    expect(total.value).toBe(0)
    dispose()
  })
})
