import assert from 'node:assert/strict'
import { mkdir } from 'node:fs/promises'
import { chromium, webkit } from 'playwright'
import { launchPinned } from './pinned-browsers.mjs'
import { preview } from 'vite'

async function check(browser, url, capture) {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 940 },
    colorScheme: 'light',
  })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(6000)
  await page.goto(new URL('/', url).href)
  await page.getByRole('button', { name: 'Two-way binding', exact: true }).click()
  await page.getByRole('link', { name: 'Try 1,000 fields' }).click()
  await page.waitForURL(url)
  const form = page.getByRole('form', { name: 'Bin quantities' })
  const fields = form.locator(':scope > label > input')
  const button = (name) => page.getByRole('button', { name, exact: true })
  const status = (id) => page.locator('#status-' + id).textContent()
  const number = async (selector) =>
    Number((await page.locator(selector).textContent()).replaceAll(',', ''))
  const values = () => fields.evaluateAll((nodes) => nodes.map((node) => node.value))
  const edits = () => number('[data-edits]')
  const invalid = () => number('[data-count="invalid"]')
  const sum = () => number('[data-units]')
  const next = button('Next issue')
  const reset = button('Reset edits')
  const first = page.getByRole('textbox', { name: 'Bin A-001 quantity', exact: true })
  const second = page.locator('#A-002')
  const third = page.locator('#A-003')
  const last = page.locator('#J-100')
  await first.waitFor()
  assert.equal(await fields.count(), 1000)
  assert.equal(await form.evaluate((el) => getComputedStyle(el).display), 'grid')
  assert.equal(await first.evaluate((el) => getComputedStyle(el).flexGrow), '1')
  // Chromium can defer layout for offscreen controls in a content-visibility grid.
  // Request geometry for every box before checking heights. With only an
  // every() pass, the first skipped field would short-circuit the layout reads.
  await fields.evaluateAll((nodes) => {
    for (const input of nodes) input.getBoundingClientRect()
  })
  assert.ok(
    await fields.evaluateAll((nodes) => nodes.every((n) => n.isConnected && n.offsetHeight > 0)),
  )
  const original = await values()
  const originalTotal = original.reduce((n, value) => n + Number(value), 0)
  assert.equal(await sum(), originalTotal)
  assert.equal(await edits(), 0)
  assert.ok(await reset.isDisabled())
  assert.ok(await next.isDisabled())
  const neighbor = await second.elementHandle()

  await first.fill('3')
  await second.fill('17.5')
  await third.fill('0')
  assert.equal(await status('A-001'), 'Low')
  assert.equal(await status('A-002'), 'Invalid')
  assert.equal(await status('A-003'), 'Empty')
  assert.equal(await second.getAttribute('aria-invalid'), 'true')
  assert.equal(await first.inputValue(), '3')
  assert.equal(await edits(), 3)
  assert.equal(await invalid(), 1)
  assert.equal(
    await sum(),
    originalTotal - Number(original[0]) - Number(original[1]) - Number(original[2]) + 3,
  )
  if (capture) await page.screenshot({ path: 'test-results/grid.png', animations: 'disabled' })

  await next.click()
  assert.equal(await page.evaluate(() => document.activeElement.id), 'A-002')
  await second.fill('120')
  assert.equal(await status('A-002'), 'In stock')
  assert.equal(await second.getAttribute('aria-invalid'), 'false')
  assert.ok(await next.isDisabled())
  await third.fill('')
  assert.equal(await status('A-003'), 'Required')
  await next.click()
  assert.equal(await page.evaluate(() => document.activeElement.id), 'A-003')
  await third.fill(original[2])
  assert.equal(await edits(), 2)
  assert.equal(await invalid(), 0)

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 760 })
    await page.emulateMedia({ colorScheme: width === 390 ? 'light' : 'dark' })
    await page.evaluate(() => window.scrollTo(0, 0))
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.toolbar, .toolbar nav, form > label')].every(
            (el) => el.scrollWidth <= el.clientWidth + 1,
          ),
      ),
      'Overflow at ' + width + ' px',
    )
    assert.equal(await fields.count(), 1000)
    if (capture && width === 390) await page.screenshot({ path: 'test-results/grid-mobile.png' })
  }

  await button('Jump to aisle J').click()
  assert.ok(
    await page.evaluate(() => {
      const field = document.activeElement
      const rect = field.getBoundingClientRect()
      return (
        field.id === 'J-001' &&
        rect.top >= document.querySelector('.toolbar').getBoundingClientRect().bottom &&
        rect.bottom <= innerHeight
      )
    }),
    'Aisle navigation must focus a visible bin',
  )
  await page.locator('#J-099').fill('12')
  await last.fill('10000')
  assert.equal(await status('J-100'), 'Invalid')
  await next.click()
  assert.equal(await page.evaluate(() => document.activeElement.id), 'J-100')
  await last.fill('9999')
  assert.equal(await invalid(), 0)
  assert.equal(await page.locator('#J-099').inputValue(), '12')
  assert.equal(await second.inputValue(), '120')
  assert.equal(await first.inputValue(), '3')
  assert.ok(await neighbor.evaluate((el) => el === document.querySelector('#A-002')))
  await reset.click()
  assert.deepEqual(await values(), original)
  assert.equal(await sum(), originalTotal)
  assert.equal(await edits(), 0)
  assert.ok(await reset.isDisabled())
  await page.getByRole('link', { name: 'Back to playground' }).click()
  await page.getByRole('heading', { name: /BingoX Playground/ }).waitFor()
  assert.deepEqual(errors, [])
}

// Offscreen content may skip layout. Check focus and identity without forcing
// a layout pass over every descendant of the grid.
async function checkWindowed(browser, url) {
  const page = await browser.newPage({ viewport: { width: 390, height: 760 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(6000)
  try {
    await page.goto(url)
    const grid = page.locator('.bingo-form-grid')
    assert.ok(await grid.evaluate((el) => el.classList.contains('bingo-form-windowed')))
    assert.equal(
      await grid.evaluate((el) =>
        getComputedStyle(el).getPropertyValue('--bingo-field-block-size').trim(),
      ),
      '36px',
    )
    const labels = grid.locator(':scope > label')
    assert.equal(await labels.count(), 1000)
    assert.ok(
      await labels.first().evaluate((el) => {
        const supported =
          CSS.supports('content-visibility', 'auto') &&
          CSS.supports('contain-intrinsic-block-size', 'auto 1.5rem')
        return !supported || getComputedStyle(el).contentVisibility === 'auto'
      }),
    )
    const first = page.locator('#A-001')
    const last = page.locator('#J-100')
    const identity = await first.elementHandle()
    await first.fill('25')
    await page.getByRole('button', { name: 'Jump to aisle J' }).click()
    await page.waitForFunction(() => {
      const input = document.activeElement
      const box = input.getBoundingClientRect()
      return input.id === 'J-001' && box.height > 0 && box.bottom <= innerHeight && box.top >= 0
    })
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(() => document.activeElement.id), 'J-002')
    await last.focus()
    await last.fill('invalid')
    assert.equal(await last.getAttribute('aria-invalid'), 'true')
    await page.getByRole('button', { name: 'Jump to aisle A' }).click()
    await page.getByRole('button', { name: 'Next issue', exact: true }).click()
    await page.waitForFunction(() => {
      const field = document.activeElement
      const box = field.getBoundingClientRect()
      return field.id === 'J-100' && box.height > 0 && box.top >= 0 && box.bottom <= innerHeight
    })
    await first.focus()
    assert.equal(await first.inputValue(), '25')
    assert.ok(await identity.evaluate((el) => el === document.querySelector('#A-001')))
    assert.equal(await grid.locator('input').count(), 1000)
    await grid.evaluate((el) => el.classList.remove('bingo-form-windowed'))
    assert.equal(
      await labels
        .first()
        .evaluate((el) => getComputedStyle(el).getPropertyValue('content-visibility') || 'visible'),
      'visible',
    )
    assert.equal(await first.inputValue(), '25')
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}

async function checkAutomaticLayout(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  page.setDefaultTimeout(6000)
  try {
    const field = '<label><input><span>Valid</span></label>'
    await page.setContent('<!doctype html><form>' + field.repeat(127) + '</form>')
    await page.addStyleTag({ path: 'packages/core/dense.css' })
    const display = () =>
      page
        .locator('label')
        .first()
        .evaluate((el) => getComputedStyle(el).display)
    assert.equal(await display(), 'inline')
    await page
      .locator('form')
      .evaluate((form, html) => form.insertAdjacentHTML('beforeend', html), field.repeat(873))
    if (
      await page.evaluate(
        () =>
          CSS.supports('content-visibility', 'auto') &&
          CSS.supports('contain-intrinsic-size', 'auto 14rem auto 1.5rem'),
      )
    )
      assert.equal(await display(), 'inline-block')
    const inputs = page.locator('input')
    await inputs.nth(998).focus()
    await page.keyboard.press('Tab')
    assert.equal(await inputs.last().evaluate((el) => el === document.activeElement), true)
    await inputs.last().fill('Keep')
    await page.setViewportSize({ width: 320, height: 650 })
    await inputs.first().focus()
    await page.evaluate(
      () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
    )
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    )
    assert.equal(await inputs.last().inputValue(), 'Keep')
    await page.locator('form').evaluate((form) => form.setAttribute('data-bingo-layout', 'manual'))
    assert.equal(await display(), 'inline')
    await page.locator('form').evaluate((form) => {
      form.removeAttribute('data-bingo-layout')
      form.className = 'custom'
    })
    assert.equal(await display(), 'inline')
    assert.equal(await inputs.count(), 1000)
  } finally {
    await page.close()
  }
}

// Exercise the package stylesheet independently of the playground's grid overrides.
async function checkInline(browser) {
  const page = await browser.newPage({ viewport: { width: 320, height: 640 } })
  page.setDefaultTimeout(6000)
  try {
    await page.setContent(
      '<!doctype html><form class="bingo-form-windowed">' +
        '<label><input aria-label="Quantity"><span>Valid</span></label>'.repeat(1000) +
        '</form>',
    )
    await page.addStyleTag({ path: 'packages/core/form.css' })
    const form = page.locator('form')
    const first = form.locator('input').first()
    const last = form.locator('input').last()
    const label = form.locator('label').first()
    assert.equal(await label.evaluate((el) => getComputedStyle(el).display), 'inline')
    await form.evaluate((el) => {
      el.style.setProperty('--bingo-field-size', '24rem')
      el.style.lineHeight = '20px'
    })
    for (const windowed of [false, true]) {
      await form.evaluate((el, skip) => {
        el.className = skip ? 'bingo-form-inline bingo-form-windowed' : 'bingo-form-inline'
      }, windowed)
      await first.fill('42')
      assert.ok(
        await label.evaluate((el, skip) => {
          const supported =
            CSS.supports('content-visibility', 'auto') &&
            CSS.supports('contain-intrinsic-block-size', 'auto 1.5rem')
          const style = getComputedStyle(el)
          const visibility = style.getPropertyValue('content-visibility') || 'visible'
          const status = el.querySelector('span')
          status.textContent = 'Invalid'.repeat(20)
          return (
            style.display === 'inline-block' &&
            visibility === (skip && supported ? 'auto' : 'visible') &&
            status.offsetHeight > 20 &&
            status.scrollWidth <= status.clientWidth + 1 &&
            el.offsetWidth === el.parentElement.clientWidth &&
            document.documentElement.scrollWidth <= innerWidth
          )
        }, windowed),
        'An inline label must fit the narrow form and wrap long messages',
      )
      await page.keyboard.press('Tab')
      assert.ok(
        await form
          .locator('input')
          .nth(1)
          .evaluate((el) => el === document.activeElement),
      )
      await last.fill('99')
      assert.ok(await last.evaluate((el) => el === document.activeElement))
      assert.equal(await first.inputValue(), '42')
      assert.equal(await form.locator('input').count(), 1000)
    }
  } finally {
    await page.close()
  }
}

await mkdir('test-results', { recursive: true })
const server = await preview({
  root: 'examples/playground',
  preview: { host: '127.0.0.1', port: 0, open: false },
})
try {
  const url = 'http://127.0.0.1:' + server.httpServer.address().port + '/grid.html'
  for (const engine of [chromium, webkit]) {
    const browser = await launchPinned(engine)
    try {
      await check(browser, url, engine === chromium)
      await checkWindowed(browser, url)
      await checkInline(browser)
      await checkAutomaticLayout(browser)
      console.log(
        engine.name() +
          ' 1,000 mounted bins, validation, navigation, windowed focus, inline labels, mobile layout and reset OK',
      )
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
}
