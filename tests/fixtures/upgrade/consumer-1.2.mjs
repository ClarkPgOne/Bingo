import assert from 'node:assert/strict'
import { createRoot, signal } from 'bingox'
import { action } from 'bingox/async'
import { avgBy, countBy, groupBy, sumBy } from 'bingox/compute'
import { defineBinding, queryParam } from 'bingox/forms'
import { remember } from 'bingox/memory'

const cents = defineBinding({ format: String, parse: Number })
assert.equal(cents.parse(cents.format(125)), 125)

const { dispose, price, save, total } = createRoot((dispose) => {
  const price = signal(5)
  const rows = [{ price }, { price: signal(1) }]
  const read = (row) => row.price.value
  const total = sumBy.track(() => rows, read)
  assert.equal(total.value, 6)
  assert.equal(avgBy.track(() => rows, read).value, 3)
  assert.equal(
    countBy.track(
      () => rows,
      (row) => read(row) > 1,
    ).value,
    1,
  )
  assert.equal(groupBy.track(() => rows, read).value.get(5)[0], rows[0])
  // In Node, the 1.2 compiler targets preserve initial values without browser storage.
  assert.equal(queryParam.cell('q', 'first').value, 'first')
  assert.equal(remember.cell(price, 'unit').value, 5)
  const save = action(async function () {
    assert.equal(this.isCurrent(), true)
    return total.value
  })
  return { dispose, price, save, total }
})
price.value = 10
assert.equal(total.value, 11)
assert.equal(await save(), 11)
assert.equal(save.success, true)
assert.equal(save.data, 11)
dispose()
assert.equal(await save(), undefined)
