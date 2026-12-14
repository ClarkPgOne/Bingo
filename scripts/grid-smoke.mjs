import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { chromium, webkit } from 'playwright'
import { preview } from 'vite'

const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
async function launch(engine) {
  try {
    return await engine.launch()
  } catch (error) {
    if (engine !== chromium || !existsSync(chrome)) throw error
    return chromium.launch({ channel: 'chrome' })
  }
}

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
  await page.getByRole('heading', { name: /Bingo Playground/ }).waitFor()
  assert.deepEqual(errors, [])
}

await mkdir('test-results', { recursive: true })
const server = await preview({
  root: 'examples/playground',
  preview: { host: '127.0.0.1', port: 0, open: false },
})
try {
  const url = 'http://127.0.0.1:' + server.httpServer.address().port + '/grid.html'
  for (const engine of [chromium, webkit]) {
    const browser = await launch(engine)
    try {
      await check(browser, url, engine === chromium)
      console.log(
        engine.name() + ' 1,000 mounted bins, validation, navigation, mobile layout and reset OK',
      )
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
}
