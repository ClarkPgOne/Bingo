import assert from 'node:assert/strict'

export async function openCart(page, origin) {
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.goto(origin.replace(/\/$/, '') + '/#/')
  await page.getByRole('button', { name: 'Cart', exact: true }).click()
  const total = page.locator('.cart-summary strong')
  assert.equal(await total.textContent(), 'Total $23')
  return page.getByLabel('Notebook quantity', { exact: true })
}

export async function checkCart(page, origin, folder) {
  const notebook = await openCart(page, origin)
  const total = page.locator('.cart-summary strong')
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const saved = await notebook.elementHandle()
  if (process.env.BINGO_TEST_TRACE === '1') {
    await notebook.fill('2')
    assert.equal(await total.textContent(), 'Total $32')
    const logs = await page.locator('.logs').textContent()
    assert.match(logs, /items\[0\]\.quantity\s+1 → 2/)
    assert.match(logs, /subtotal\s+20 → 32/)
    assert.match(logs, /total\s+23 → 32/)
    assert.ok(
      await page.evaluate(() =>
        globalThis
          .__BINGO_DEVTOOLS__()
          .entries.some(
            (entry) => entry.name === 'subtotal' && entry.inputs.includes('items[0].quantity'),
          ),
      ),
    )
    await page.screenshot({
      path: folder + '/trace-cart.png',
      fullPage: true,
      animations: 'disabled',
    })
  }
  await notebook.fill('-3')
  assert.equal(await notebook.inputValue(), '0')
  assert.equal(await total.textContent(), 'Total $11')
  await notebook.fill('123')
  assert.equal(await notebook.inputValue(), '99')
  await notebook.fill('2')
  assert.equal(await total.textContent(), 'Total $32')
  await click('Reverse')
  assert.ok(await saved.evaluate((el) => el === document.querySelectorAll('.cart-line input')[1]))
  await click('Remove Notebook')
  assert.equal(await total.textContent(), 'Total $11')
  await click('+ Pencil')
  assert.equal(await total.textContent(), 'Total $13')
  await click('Compiled')
  const source = await page.locator('.source').textContent()
  for (const part of ['deepSignal', 'listBlock', 'computed']) assert.ok(source.includes(part), part)
  await click('Source')
  await click('Reset')
  assert.equal(await total.textContent(), 'Total $23')
  const capture = (name) =>
    page.screenshot({ path: folder + '/' + name + '.png', fullPage: true, animations: 'disabled' })
  await capture('cart')
  for (const width of [641, 521, 520, 471, 390, 381, 320]) {
    await page.setViewportSize({ width, height: 844 })
    const overflow = await page.evaluate(() => {
      const issues = []
      if (document.documentElement.scrollWidth > innerWidth) issues.push('page')
      for (const el of document.querySelectorAll(
        '.tabs,.cart-demo,.cart-line,.navbar,.navbar nav',
      )) {
        if (el.scrollWidth > el.clientWidth + 1)
          issues.push((el.className || el.tagName) + ' ' + el.scrollWidth + '/' + el.clientWidth)
      }
      return issues
    })
    assert.deepEqual(overflow, [], 'Cart overflow at ' + width + ': ' + overflow.join(', '))
    if (width === 390) await capture('cart-mobile')
  }
  await click('Remove Notebook')
  await click('Remove Ink pen')
  assert.equal(await total.textContent(), 'Total $0')
  await click('+ Pencil')
  assert.equal(await total.textContent(), 'Total $5')
}
