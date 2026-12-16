import { checkAdmin } from './check-admin.mjs'
import { checkCart } from './check-cart.mjs'
import { chromium, firefox, webkit } from 'playwright'
import { preview } from 'vite'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const engine = process.env.BINGO_TEST_ENGINE ?? 'chromium'
const launcher = { chromium, firefox, webkit }[engine]
if (!launcher?.launch) throw Error('Unknown Playwright engine: ' + engine)
const url = process.env.BINGO_TEST_URL
const server = url
  ? null
  : await preview({
      root: 'examples/playground',
      preview: { host: '127.0.0.1', port: 0, open: false },
    })
const origin = url || 'http://127.0.0.1:' + server.httpServer.address().port
const options = existsSync(chromium.executablePath())
  ? {}
  : existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    ? { channel: 'chrome' }
    : { channel: 'chromium' }
let browser
try {
  if (launcher !== chromium) browser = await launcher.launch({ headless: true })
  else {
    try {
      browser = await chromium.launch({ ...options, headless: true })
    } catch (err) {
      if (!existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')) throw err
      browser = await chromium.launch({ channel: 'chrome', headless: true })
    }
  }
  const errors = []
  const page = await browser.newPage({ viewport: { width: 1440, height: 940 }, locale: 'en-US' })
  page.setDefaultTimeout(4500)
  page.on('pageerror', (err) => {
    errors.push(err.message)
    console.error(err.message)
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      errors.push(msg.text())
      console.error(msg.text())
    }
  })
  const folder = launcher === chromium ? 'test-results' : 'test-results/' + engine
  await mkdir(folder, { recursive: true })
  async function capture(name) {
    await page.screenshot({
      path: folder + '/' + name + '.png',
      fullPage: true,
      animations: 'disabled',
    })
  }
  const click = (text) => page.getByRole('button', { name: text, exact: true }).click()
  const nav = (text) => page.getByRole('link', { name: text, exact: true }).click()
  const get = (selector) => page.locator(selector).textContent()
  async function checkBrowsers(mobile = false) {
    const suffix = mobile ? '-mobile' : ''
    const report = page.locator('.browser-report')
    const picker = page.getByLabel('Browser metric', { exact: true })
    await page.getByRole('button', { name: 'Browsers', pressed: true }).waitFor()
    await report.waitFor()
    assert.equal(await picker.inputValue(), 'cold')
    assert.equal(await picker.locator('option').count(), 12)
    assert.equal(await report.locator('tbody tr').count(), 6)
    assert.equal(await page.locator('.browsers .gain-grid strong').count(), 3)
    assert.match(await get('.browser-report thead'), /Chrome|Chromium/)
    for (const name of ['Firefox', 'WebKit']) {
      assert.ok((await get('.browser-report thead')).includes(name))
    }
    async function checkTable(title, captureName) {
      const table = report.getByRole('table', { name: title })
      await table.waitFor()
      const metric = await picker.inputValue()
      for (const impl of ['native', 'before', 'bingo', 'react', 'vue', 'solid']) {
        const cells = await table.locator('.impl-' + impl + ' td').allTextContents()
        assert.equal(cells.length, 3)
        assert.ok(
          cells.every(
            (n) => (n === '—' && ['heap', 'rss'].includes(metric)) || /^-?\d+(\.\d+)?$/.test(n),
          ),
          impl + ' ' + cells,
        )
        if (metric === 'heap') assert.deepEqual(cells.slice(1), ['—', '—'])
      }
      if (mobile) {
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          title + ' overflow',
        )
      }
      if (captureName) await capture('browsers-' + captureName + suffix)
    }
    async function checkStudy(name, columns) {
      const table = page.getByRole('table', { name, exact: true })
      await table.waitFor()
      assert.equal(await table.locator('tbody tr').count(), 6)
      for (const impl of ['native', 'before', 'bingo', 'react', 'vue', 'solid']) {
        const cells = await table.locator('.impl-' + impl + ' td').allTextContents()
        assert.equal(cells.length, columns)
        assert.ok(
          cells.every((cell) => /^\d+(\.\d+)?$/.test(cell)),
          name + ' ' + impl,
        )
      }
      if (mobile) {
        assert.ok(
          await table.evaluate((el) => el.scrollWidth <= el.parentElement.clientWidth + 1),
          name + ' overflows the mobile panel',
        )
      }
      return table
    }
    const targets = page.locator('.browsers .mount-target')
    assert.match(await get('.browsers .gain h3'), /Target ≤ 1\.5× Vanilla JS time/)
    assert.equal(await targets.count(), 3)
    assert.equal(await page.locator('.browsers .mount-retest').count(), 3)
    assert.match(
      await page.locator('.browsers .mount-retest').first().textContent(),
      /30 alternating rounds .*× native/,
    )
    assert.equal(
      await page.getByRole('table', { name: 'Template cloning' }).locator('tbody td').count(),
      6,
    )
    const setup = page.getByRole('table', { name: 'Isolated setup costs', exact: true })
    await setup.waitFor()
    assert.equal(await setup.locator('tbody tr').count(), 3)
    assert.equal(await setup.locator('tbody td').count(), 6)
    assert.match(await get('.setup-study .report-tools'), /µs per 1,000 operations/)
    assert.match(await get('.setup-study .suite-context'), /524,288 component calls/)
    assert.match(await get('.setup-study .suite-context'), /32,768 effect subscriptions/)
    if (!url) {
      const study = JSON.parse(
        readFileSync(new URL('../benchmarks/results/setup.json', import.meta.url), 'utf8'),
      )
      const expected = ['chrome', 'firefox', 'webkit'].flatMap((key) =>
        ['component', 'subscription'].map((kind) => {
          const { before, bingo } = study.browsers[key][kind].medianUs
          return [(before * 1000).toFixed(2), (bingo * 1000).toFixed(2)].join(' → ')
        }),
      )
      assert.deepEqual(await setup.locator('tbody td').allTextContents(), expected)
      const { browsers } = JSON.parse(
        readFileSync(new URL('../benchmarks/results/browsers.json', import.meta.url), 'utf8'),
      )
      for (const [i, key] of ['chrome', 'firefox', 'webkit'].entries()) {
        const { native, before, bingo } = browsers[key].scenes.tree
        if (!native.cold) {
          assert.match(await targets.nth(i).textContent(), /No measurable/)
          continue
        }
        const ratio = (row) => (row.cold / native.cold).toFixed(2) + '×'
        assert.equal(
          await targets.nth(i).locator('code').textContent(),
          ratio(before) + ' → ' + ratio(bingo),
        )
        const gap = bingo.cold - 1.5 * native.cold
        const status = await targets.nth(i).locator('span').textContent()
        assert.ok(status.endsWith(gap > 0 ? 'over target' : gap < 0 ? 'under target' : 'At target'))
        if (Math.abs(gap) >= 0.001) assert.ok(status.startsWith(Math.abs(gap).toFixed(3) + ' ms'))
      }
    }
    await picker.selectOption('update')
    await checkTable(/Component tree · Partial update/, 'update')
    assert.equal(await targets.count(), 0)
    assert.equal(await setup.count(), 0)
    const branches = await checkStudy('Branch replacements', 3)
    if (!url) {
      const { browsers } = JSON.parse(
        readFileSync(new URL('../benchmarks/results/branches.json', import.meta.url), 'utf8'),
      )
      for (const id of Object.keys(browsers.chrome.medianUs)) {
        assert.deepEqual(
          await branches.locator('.impl-' + id + ' td').allTextContents(),
          ['chrome', 'firefox', 'webkit'].map((key) => browsers[key].medianUs[id].toFixed(2)),
        )
      }
    }
    await capture('browsers-branches' + suffix)
    await picker.selectOption('cold')
    await checkTable(/First mount/, 'cold')
    assert.equal(await branches.count(), 0)
    assert.match(await get('.browser-report .report-meta'), /fresh pages/)
    for (const [value, title] of [
      ['coldLayout', /First mount with layout/],
      ['mount', /Warm mount/],
      ['layout', /Update with layout/],
      ['unmount', /Unmount/],
    ]) {
      await picker.selectOption(value)
      await checkTable(title)
    }
    await click('Deep reactivity')
    await picker.selectOption('update')
    await checkTable(/Deep reactivity · Partial update/, 'deep-update')
    assert.equal(
      await page.getByRole('table', { name: 'Deep update regression' }).locator('tbody td').count(),
      9,
    )
    const changes = await page.locator('.browsers .update-delta').allTextContents()
    assert.equal(changes.length, 3)
    assert.ok(changes.every((change) => /µs (saved|added)|Change under 0\.01 µs/.test(change)))
    await picker.selectOption('cold')
    await checkTable(/Deep reactivity · First mount/, 'proxy')
    assert.equal(await targets.count(), 0)
    for (const name of ['Reactive proxy setup time', 'Proxy setup retest']) {
      const table = page.getByRole('table', { name, exact: true })
      assert.equal(await table.locator('tbody tr').count(), 3)
      assert.equal(await table.locator('tbody td').count(), 9)
    }
    await click('Frames')
    assert.equal(await picker.inputValue(), 'fps')
    await checkTable(/Deep reactivity · Measured FPS/, 'frames')
    for (const [value, title] of [
      ['frameP95', /P95 frame interval/],
      ['slow', /Slow frames/],
      ['idle', /Idle FPS/],
    ]) {
      await picker.selectOption(value)
      await checkTable(title)
    }
    assert.match(await get('.browser-report .report-meta'), /24 frame intervals/)
    await click('Component tree')
    await picker.selectOption('fps')
    await checkTable(/Component tree · Measured FPS/, 'tree-frames')
    const retest = page.getByRole('table', { name: /Firefox tree retest/ })
    if (await retest.count()) assert.equal(await retest.locator('tbody tr').count(), 6)
    const frames = await checkStudy('Firefox repeatability', 4)
    assert.match(await frames.locator('thead').textContent(), /of 540/)
    const timing = page.getByLabel('Firefox timing metric', { exact: true })
    assert.equal(await timing.inputValue(), 'medianWorkMs')
    const work = await frames.locator('tbody td:last-child').allTextContents()
    await capture('browsers-frame-jitter' + suffix)
    await timing.selectOption('medianP95Ms')
    assert.match(await frames.locator('thead th:last-child').textContent(), /P95/)
    assert.notDeepEqual(await frames.locator('tbody td:last-child').allTextContents(), work)
    if (!url) {
      const { summary } = JSON.parse(
        readFileSync(new URL('../benchmarks/results/frame-jitter.json', import.meta.url), 'utf8'),
      )
      for (const [id, row] of Object.entries(summary)) {
        assert.deepEqual(await frames.locator('.impl-' + id + ' td').allTextContents(), [
          row.medianFps.toFixed(2),
          row.worstFps.toFixed(2),
          String(row.slowCount),
          row.medianP95Ms.toFixed(3),
        ])
      }
    }
    await click('Large form')
    assert.equal(await frames.count(), 0)
    await picker.selectOption('fps')
    await checkTable(/Large form · Measured FPS/, 'form-frames')
    const repeated = page.getByRole('table', { name: /Firefox form retest/ })
    if (await repeated.count()) assert.equal(await repeated.locator('tbody tr').count(), 6)
    await click('Memory')
    assert.equal(await picker.inputValue(), 'rss')
    await checkTable(/Large form · RSS change/, 'rss')
    await picker.selectOption('heap')
    await checkTable(/Large form · JS heap change/, 'heap')
    await click('Deep reactivity')
    await checkTable(/Deep reactivity · JS heap change/, 'subscription-memory')
    const subscriptions = page.getByRole('table', { name: 'Retained subscriptions' })
    assert.equal(await subscriptions.locator('tbody tr').count(), 4)
    assert.equal(await subscriptions.locator('tbody td').count(), 12)
    await click('Large form')
    assert.equal(await subscriptions.count(), 0)
    await click('Rendering')
    assert.equal(await picker.inputValue(), 'cold')
    await picker.selectOption('update')
    await checkTable(/Large form · Partial update \(µs\)/, 'input')
    if (!url) {
      const { browsers } = JSON.parse(
        readFileSync(new URL('../benchmarks/results/browsers.json', import.meta.url), 'utf8'),
      )
      assert.deepEqual(
        await report.locator('.impl-bingo td').allTextContents(),
        ['chrome', 'firefox', 'webkit'].map((key) =>
          (browsers[key].scenes.form.bingo.update * 1000).toFixed(2),
        ),
      )
    }
    const inputs = page.getByRole('table', { name: 'Single input retest' })
    assert.equal(await inputs.locator('tbody td').count(), 9)
    const orderCheck = await get('.input-order')
    assert.match(orderCheck, /WebKit order check.*24 rounds/)
    if (!url) {
      const { summary } = JSON.parse(
        readFileSync(
          new URL('../benchmarks/results/webkit-input-order.json', import.meta.url),
          'utf8',
        ),
      )
      assert.ok(
        orderCheck.includes(
          summary.before.balanced.toFixed(2) + ' → ' + summary.bingo.balanced.toFixed(2),
        ),
      )
      const { browsers } = JSON.parse(
        readFileSync(new URL('../benchmarks/results/inputs.json', import.meta.url), 'utf8'),
      )
      for (const key of ['chrome', 'firefox', 'webkit']) {
        const {
          name,
          summary: { inputUs: row },
        } = browsers[key]
        assert.deepEqual(
          await inputs
            .getByRole('row', { name: new RegExp(name) })
            .locator('td')
            .allTextContents(),
          [
            row.before.toFixed(2),
            row.bingo.toFixed(2),
            row.improvementPct == null
              ? '—'
              : (Math.abs(row.improvementPct) < 0.05 ? 0 : row.improvementPct).toFixed(1) + '%',
          ],
        )
      }
    }
    await click('Workloads')
  }
  async function checkComplex(mobile = false) {
    const suffix = mobile ? '-mobile' : ''
    const report = page.locator('.complex-report')
    await page.getByRole('button', { name: 'Workloads', pressed: true }).waitFor()
    for (const [scene, id, columns] of [
      ['Component tree', 'tree', 5],
      ['Deep reactivity', 'deep', 4],
      ['Large form', 'form', 5],
      ['Stability', 'stability', 4],
    ]) {
      if (id !== 'tree') await click(scene)
      const table = report.getByRole('table', { name: scene + ' results' })
      await table.waitFor()
      if (id === 'tree') {
        assert.match(await get('.complex-report thead'), /P95 update/)
        assert.equal(await page.locator('.complex .gain-grid strong').count(), 4)
      } else if (id === 'deep') {
        await click('Memory')
        assert.match(await get('.complex-report thead'), /Mounted JS heap/)
      } else if (id === 'form') {
        assert.match(await get('.complex-report thead'), /Listener change/)
        await click('Rendering')
        assert.match(await get('.complex-report thead'), /Update with layout/)
      } else {
        assert.match(await get('.complex-report thead'), /Heap trend/)
        assert.equal(await page.locator('.stability-plot polyline').count(), 2)
        const control = page.getByLabel('Compare stability with')
        assert.equal(await control.inputValue(), 'before')
        await control.selectOption('solid')
        await page.getByRole('img', { name: /BingoX and Solid/ }).waitFor()
        assert.match(await get('.stability-key'), /Solid/)
        await page.getByText('View samples', { exact: true }).click()
        await page.locator('.stability details table').waitFor()
        const samples = await page.locator('.stability details tbody tr').count()
        assert.ok(samples > 0)
        for (const line of await page.locator('.stability-plot polyline').all()) {
          const points = (await line.getAttribute('points')).trim().split(/\s+/)
          assert.equal(points.length, samples)
          assert.ok(points.every((pair) => pair.split(',').map(Number).every(Number.isFinite)))
        }
      }
      assert.equal(await table.locator('tbody tr').count(), id === 'deep' ? 7 : 6)
      for (const impl of ['native', 'before', 'bingo', 'react', 'vue', 'solid']) {
        const cells = await table.locator('.impl-' + impl + ' td').allTextContents()
        assert.equal(cells.length, columns)
        assert.ok(
          cells.every((cell) => cell.trim() && Number.isFinite(Number(cell.replaceAll(',', '')))),
          scene + ' ' + impl,
        )
      }
      if (mobile) {
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          scene + ' overflow',
        )
      }
      await capture('complex-' + id + suffix)
      if (id === 'stability') {
        await click('Continuous updates')
        assert.match(await get('.complex-report'), /10,000 updates/)
        assert.equal(await get('.stability-caption'), 'Updates')
        assert.equal(await page.locator('.stability details tbody tr').count(), 11)
        assert.equal(await page.getByLabel('Compare stability with').inputValue(), 'solid')
        await capture('complex-live' + suffix)
        await click('Mount cycles')
        assert.equal(await get('.stability-caption'), 'Cycles')
      }
    }
    await click('Component tree')
    assert.equal(await page.locator('.stability-plot').count(), 0)
    await click('Lists')
    await page.getByLabel('Dataset').waitFor()
  }
  await page.goto(origin, { waitUntil: 'networkidle' })
  await capture('playground')
  assert.deepEqual(errors, [])
  assert.equal(await get('.counter strong'), '0')
  await click('+')
  await click('+')
  assert.equal(await get('.counter b'), '4')
  assert.match(await get('.logs'), /1 → 2/)
  if (process.env.BINGO_TEST_TRACE === '1') {
    assert.match(await get('.logs'), /Statecount\s+1 → 2/)
    assert.match(await get('.logs'), /Derivedcount → double\s+2 → 4/)
    assert.match(await get('.logs'), /DOM × 2/)
    await capture('trace')
    assert.match(await get('.logs'), /strong\s+1 → 2/)
  }
  await click('−')
  assert.equal(await get('.counter strong'), '1')
  await click('Clear')
  assert.equal(await page.locator('.log').count(), 0)
  await click('Reset')
  assert.equal(await get('.counter strong'), '0')
  await click('Compiled')
  assert.match(await get('.source'), /count\.value/)
  await click('Source')
  assert.match(await get('.source'), /count\+\+/)
  await click('Two-way binding')
  await page.locator('.binding input').fill('world')
  assert.equal(await get('.binding h2'), 'Hello, world!')
  await click('Clear input')
  assert.equal(await get('.binding h2'), 'Hello, friend!')
  await click('To-do list')
  await page.getByLabel('New task').fill('Check the starter project')
  await click('Add')
  assert.equal(await page.locator('.todos li').count(), 3)
  await page.getByText('Check the starter project', { exact: true }).click()
  assert.equal(await get('.todos small'), '1 task left')
  await page.getByRole('button', { name: 'Delete task' }).last().click()
  assert.equal(await page.locator('.todos li').count(), 2)
  await click('Switch to dark mode')
  assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')
  await capture('todos-dark')
  await click('Switch to light mode')
  await nav('Guide')
  await page.locator('.guide').waitFor()
  await capture('guide')
  await nav('Benchmarks')
  await checkBrowsers()
  await checkComplex()
  await page.locator('.report .impl-bingo').waitFor()
  await capture('frameworks')
  assert.equal(await page.locator('.report tbody tr').count(), 6)
  assert.match(await get('.report'), /Solid/)
  await click('With layout')
  await page.getByLabel('Dataset').selectOption('10000-string')
  await click('Memory')
  assert.match(await get('.report'), /Retained nodes/)
  await capture('memory')
  await page.getByLabel('Dataset').selectOption('1000')
  await click('DOM commit')
  await click('Quick test')
  await click('Run test')
  await page.getByText('Median of 5 runs', { exact: true }).waitFor({ timeout: 20000 })
  console.log(
    '1000 rows (BingoX / native):',
    await page.locator('.measurement code').allTextContents(),
  )
  await page.getByLabel('Row count').selectOption('10000')
  await click('Run test')
  await page.getByText('Median of 5 runs', { exact: true }).waitFor({ timeout: 30000 })
  console.log(
    '10000 rows (BingoX / native):',
    await page.locator('.measurement code').allTextContents(),
  )
  await capture('benchmark')
  await nav('Examples')
  await page.locator('.counter').waitFor()
  await page.setViewportSize({ width: 390, height: 844 })
  await click('+')
  assert.equal(await get('.counter strong'), '1')
  await capture('mobile')
  for (const target of ['Examples', 'Guide', 'Benchmarks']) {
    await nav(target)
    await page.waitForFunction((label) => document.title.endsWith(label), target)
    assert.ok(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      target + ' overflow',
    )
  }
  await checkBrowsers(true)
  await checkComplex(true)
  await capture('frameworks-mobile')
  await page.setViewportSize({ width: 320, height: 740 })
  for (const tab of ['Browsers', 'Workloads', 'Lists', 'Quick test']) {
    await click(tab)
    assert.ok(
      await page.evaluate(() => {
        const menus = document.querySelectorAll('.tabs, .complex-tabs, .report-tabs, .navbar')
        return (
          document.documentElement.scrollWidth <= innerWidth &&
          [...menus].every((menu) => menu.scrollWidth <= menu.clientWidth + 1)
        )
      }),
      tab + ' controls overflow at 320 px',
    )
  }
  await checkCart(page, origin, folder)
  await click('Quote')
  const quote = page.getByRole('form', { name: 'Print quote' })
  const quoteTotal = quote.locator('.cart-summary strong')
  assert.equal(await quoteTotal.textContent(), '$40.00')
  await quote.getByLabel('Posters price').fill('14.50')
  await quote.getByLabel('Posters quantity').fill('3')
  assert.equal(await quoteTotal.textContent(), '$58.50')
  await quote.getByRole('button', { name: 'Save in tab' }).click()
  await quote.getByText('Saved $58.50').waitFor()
  await click('Counter')
  await click('Quote')
  assert.equal(await quoteTotal.textContent(), '$58.50')
  for (const width of [320, 390, 521, 850, 1280, 1440]) {
    await page.setViewportSize({ width, height: 902 })
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.tabs,.quote-demo')].every(
            (el) => el.scrollWidth <= el.clientWidth + 1,
          ),
      ),
      'Quote overflow at ' + width,
    )
    if (width === 320 || width === 1440) await capture('quote-' + width)
  }
  await click('Reset')
  assert.equal(await quoteTotal.textContent(), '$40.00')
  await page.getByRole('button', { name: 'Props', exact: true }).click()
  const tickets = page.getByRole('region', { name: 'Workshop tickets' })
  const quantity = tickets.getByLabel('Seats selected')
  assert.equal(await quantity.textContent(), '1')
  assert.equal(await tickets.locator('.ticket-picker span').textContent(), '1 × $18 per seat')
  await tickets.getByRole('button', { name: 'Add seat' }).click()
  assert.equal(await quantity.textContent(), '2')
  assert.equal(await tickets.locator('.ticket-picker span').textContent(), '2 × $18 per seat')
  assert.match(await tickets.textContent(), /2 seats selectedTotal \$36/)
  const discount = tickets.getByRole('checkbox', { name: 'Save $6 per seat' })
  const activity = tickets.locator('.context-activity')
  await activity.locator('summary').click()
  assert.match(await activity.textContent(), /Props provided the price/)
  await discount.check()
  assert.match(await activity.locator('li').last().textContent(), /Price requested a change/)
  assert.equal(await tickets.locator('.ticket-picker span').textContent(), '2 × $12 per seat')
  assert.match(await tickets.textContent(), /2 seats selectedTotal \$24/)
  await tickets.getByRole('button', { name: 'Reset seats' }).click()
  assert.ok(await discount.isChecked())
  assert.equal(await tickets.locator('.ticket-picker span').textContent(), '1 × $12 per seat')
  assert.match(await tickets.textContent(), /1 seat selectedTotal \$12/)
  await discount.uncheck()
  assert.equal(await tickets.locator('.ticket-picker span').textContent(), '1 × $18 per seat')
  assert.equal(await quantity.textContent(), '1')
  assert.match(await tickets.textContent(), /1 seat selectedTotal \$18/)
  await page.setViewportSize({ width: 320, height: 720 })
  assert.ok(await tickets.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await checkAdmin(page, origin, folder)
  assert.deepEqual(errors, [])
  console.log('Browser interactions, DOM changes, routing, benchmarks and mobile layout OK')
} finally {
  await browser?.close()
  if (server) await new Promise((done) => server.httpServer.close(done))
}
