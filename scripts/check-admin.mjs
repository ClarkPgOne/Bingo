import assert from 'node:assert/strict'

export async function openAdmin(page, origin) {
  const app = page.locator('main.paper-trail')
  await page.goto(new URL('#/', origin).href)
  await page.locator('header').getByRole('link', { name: 'Admin', exact: true }).click()
  await app.getByRole('heading', { name: 'Fulfillment queue' }).waitFor()
  assert.equal(new URL(page.url()).hash, '#/admin')
  return app
}

/** Exercise the lazy route and shared store through the public UI in a fresh browser tab. */
export async function checkAdmin(page, origin, folder) {
  const desktop = { width: 1440, height: 940 }
  const app = page.locator('main.paper-trail')
  const section = app.getByRole('navigation', { name: 'Store sections' })
  const button = (name) => app.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const text = async (selector) => (await app.locator(selector).textContent()).trim()
  const products = app.locator('.pt-product')
  const orders = app.locator('.pt-order')
  const stock = app.getByLabel('Stock filter')
  const search = app.getByLabel('Search inventory')
  const status = app.getByLabel('Order status')
  const capture = (name) =>
    page.screenshot({
      path: folder + '/' + name + '.png',
      fullPage: true,
      animations: 'disabled',
    })
  async function navigate(name) {
    await section.getByRole('link', { name, exact: true }).click()
    await section.locator('a[aria-current="page"]').filter({ hasText: name }).waitFor()
  }
  async function totals(sales, open, units) {
    const values = await app.locator('.pt-metrics strong').allTextContents()
    assert.deepEqual(values.slice(0, 3), [sales, String(open), String(units)])
  }
  async function checkWidth(width) {
    const overflow = await page.evaluate(() => {
      const targets = document.querySelectorAll(
        '.paper-trail, .paper-trail nav, .pt-panel, .pt-row, .pt-editor, .pt-metrics, .pt-controls',
      )
      return [...targets]
        .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
        .map((el) => el.className || el.localName)
    })
    assert.deepEqual(
      overflow,
      [],
      'Store controls overflow at ' + width + ' px: ' + overflow.join(', '),
    )
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      'Store page overflow at ' + width + ' px',
    )
  }

  await page.setViewportSize(desktop)
  try {
    await openAdmin(page, origin)
    await totals('$61.50', 3, 73)
    assert.equal(await app.locator('.pt-queue').count(), 3)
    assert.equal(await app.locator('.pt-restock').count(), 3)
    await checkWidth(desktop.width)
    await capture('admin')

    // Follow the dashboard's deep link, then combine the stock and search filters.
    await app
      .locator('.pt-metrics')
      .getByRole('link', { name: /Low stock/ })
      .click()
    await stock.waitFor()
    assert.equal(await stock.inputValue(), 'low')
    assert.equal(await products.count(), 3)
    await stock.selectOption('out')
    assert.equal(await products.count(), 1)
    assert.match(await products.first().textContent(), /Pocket journal/)
    await search.fill('notebook')
    await click('Clear filters')
    assert.equal(await products.count(), 6)
    assert.equal(await search.inputValue(), '')
    assert.equal(await stock.inputValue(), 'all')
    await search.fill('nb-01')
    assert.equal(await products.count(), 1)
    await click('Edit Grid notebook')
    const editor = app.getByRole('form', { name: 'Edit product' })
    const units = editor.getByLabel('Available units')
    const price = editor.getByLabel('Unit price ($)')
    assert.equal(await units.inputValue(), '21')
    assert.equal(await price.inputValue(), '14.50')
    await units.fill('-1')
    await click('Save changes')
    assert.match(await text('.pt-editor [role=alert]'), /whole quantity/)
    await units.fill('8')
    await price.fill('16.755')
    await click('Save changes')
    assert.match(await text('.pt-editor [role=alert]'), /two decimal places/)
    await totals('$61.50', 3, 73)
    await price.fill('16.75')
    await click('Save changes')
    await editor.waitFor({ state: 'detached' })
    assert.match(await products.first().textContent(), /\$16\.75.*8 available/)
    await totals('$61.50', 3, 60)

    await navigate('Orders')
    await status.selectOption('Cancelled')
    await click('Show all orders')
    assert.equal(await orders.count(), 5)
    // Existing orders must retain the price at which the order was placed.
    assert.match(await text('[data-order="1044"]'), /\$43\.50/)
    const create = app.getByRole('form', { name: 'Create order' })
    const item = create.locator('select')
    const quantity = create.getByLabel('Quantity')
    await item.selectOption('NB-04')
    assert.ok(await button('Sold out').isDisabled())
    await item.selectOption('NB-01')
    await quantity.fill('9')
    await click('Place order')
    assert.match(await text('.pt-create [role=alert]'), /whole quantity from 1 to 8/)
    assert.equal(await orders.count(), 5)
    await quantity.fill('3')
    assert.equal(await text('.pt-total strong'), '$50.25')
    await click('Place order')
    await totals('$61.50', 4, 57)
    assert.match(await text('[data-order="1046"]'), /\$50\.25.*Open/)
    await page.reload()
    await button('Cancel order #1046').waitFor()
    assert.equal(await text('.pt-create small'), '5 available · $16.75 each')
    await click('Cancel order #1046')
    await totals('$61.50', 3, 60)
    assert.equal(await text('.pt-create small'), '8 available · $16.75 each')
    await status.selectOption('Cancelled')
    assert.equal(await orders.count(), 1)
    assert.equal(await text('[data-order="1046"] .pt-badge'), 'Cancelled')
    assert.equal(await orders.locator('button').count(), 0)
    await quantity.fill('2')
    await click('Place order')
    assert.equal(await status.inputValue(), 'All')
    await click('Fulfill order #1047')
    await totals('$95.00', 3, 58)
    assert.equal(await text('[data-order="1047"] .pt-badge'), 'Fulfilled')
    assert.equal(await app.locator('[data-order="1047"] button').count(), 0)
    await click('Reset demo')
    await click('Keep changes')
    await totals('$95.00', 3, 58)
    await click('Reset demo')
    await click('Restore demo')
    await app.getByRole('heading', { name: 'Fulfillment queue' }).waitFor()
    await page.reload()
    await app.getByRole('heading', { name: 'Fulfillment queue' }).waitFor()
    await totals('$61.50', 3, 73)

    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 740 })
      await checkWidth(width)
      if (width === 390) await capture('admin-mobile')
      await navigate('Inventory')
      await click('Edit Grid notebook')
      await editor.waitFor()
      await checkWidth(width)
      await click('Cancel')
      await navigate('Orders')
      await create.waitFor()
      assert.equal(await orders.count(), 5)
      await checkWidth(width)
      await navigate('Overview')
    }
  } finally {
    await page.setViewportSize(desktop)
  }
}
