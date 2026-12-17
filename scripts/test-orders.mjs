import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, firefox, webkit } from 'playwright'
import { service, snapshot } from './orders-service.mjs'

const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const { version } = json('package.json')

function prepare(dir) {
  const pkg = resolve('dist/development/npm', version, 'create-bingox-' + version + '.tgz')
  const run = (args, cwd) => execFileSync('npm', args, { cwd, stdio: 'inherit' })
  // Resolve the CLI only from this build, even when another candidate has the same version.
  run(
    [
      'exec',
      '--yes',
      '--offline',
      '--cache',
      join(dir, 'cache'),
      '--package=' + pkg,
      '--',
      'create-bingox',
      'sales',
    ],
    dir,
  )
  const app = join(dir, 'sales')
  cpSync('tests/fixtures/orders', join(app, 'src'), { recursive: true })
  run(['install', '--prefer-offline', '--no-audit', '--no-fund', '--ignore-scripts'], app)
  for (const name of ['bingox', '@bingox/store', '@bingox/router', '@bingox/vite-plugin']) {
    assert.equal(json(join(app, 'node_modules', name, 'package.json')).version, version, name)
  }
  // Use the starter's production build, including its own TypeScript check.
  assert.match(json(join(app, 'package.json')).scripts.build, /tsc --noEmit/)
  run(['run', 'build'], app)
  return join(app, 'dist')
}

async function text(page, selector, value) {
  await page.waitForFunction(
    ([selector, value]) => document.querySelector(selector)?.textContent === value,
    [selector, value],
  )
}
async function form(page, name) {
  await text(page, '#stock', '5')
  await text(page, '#delivery option:last-child', 'Pickup')
  assert.equal(await page.inputValue('#delivery'), '')
  assert.equal(await page.locator('#delivery option:checked').textContent(), 'Pickup')
  assert(await page.isDisabled('#place'))
  await page.fill('#customer', 'Draft')
  await text(page, '#summary', 'Draft')
  await page.click('#clear')
  await text(page, '#summary', '')
  assert.equal(await page.inputValue('#customer'), '')
  await page.fill('#customer', name)
  await text(page, '#summary', name)
  await page.fill('#units', '3')
  await text(page, '#observed', '3')
  await text(page, '#due', '3750')
  await page.click('#contract')
  await text(page, '#due', '3000')
  await page.selectOption('#labels', ['fragile', 'gift'])
  await text(page, '#meta', 'Retail')
  await page.fill('#metadata', '{')
  await page.locator('#metadata').blur()
  await page.waitForSelector('#repair')
  await page.fill('#metadata', '{"department":"Online"}')
  await page.locator('#metadata').blur()
  await page.click('#repair')
  await text(page, '#meta', 'Online')
  await page.click('#home')
  await text(page, '#blocked', '1')
  await text(page, '#busy', 'Idle')
  assert.equal(new URL(page.url()).pathname, '/shop/new')
  assert.equal(await page.inputValue('#customer'), name)
}
async function journal(p, expected) {
  await p.click('#journal')
  await text(p, 'h2', 'Sales journal')
  await p.waitForSelector('li:nth-child(2)')
  assert.deepEqual(await p.locator('li').allTextContents(), expected)
  const first = await p.locator('li').first().elementHandle()
  await p.click('#reverse')
  await text(p, 'li', expected[1])
  assert(await first.evaluate((el) => el === document.querySelector('li:last-child')))
  await p.evaluate(() => history.back())
  await p.waitForSelector('#customer')
  await p.evaluate(() => history.forward())
  await p.waitForSelector('li:nth-child(2)')
  assert.deepEqual(await p.locator('li').allTextContents(), expected)
  await p.reload()
  await text(p, '#stock', '0')
  await p.waitForSelector('li:nth-child(2)')
  assert.deepEqual(await p.locator('li').allTextContents(), expected)
}
async function exercise(type, dist, tmp) {
  const file = join(tmp, type.name() + '.sqlite')
  const useChrome =
    type === chromium &&
    !existsSync(type.executablePath()) &&
    existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  const app = await service(dist, file)
  let browser
  const pages = []
  const pageErrors = []
  const names = ['Alex', 'Blair']
  let winner
  try {
    browser = await type.launch(useChrome ? { channel: 'chrome' } : {})
    for (let i = 0; i < 2; i++) {
      const p = await browser.newPage()
      p.setDefaultTimeout(8000)
      p.on('pageerror', (e) => {
        pageErrors.push(e.message)
        console.error(e)
      })
      pages.push(p)
    }
    const [p, q] = pages
    await p.goto(app.url)
    await text(p, 'h2', 'Dashboard')
    await p.click('#report')
    await app.guardStarted()
    await text(p, '#busy', 'Pending')
    await p.click('#new')
    await text(p, '#cancelled', '1')
    await app.resume()
    await text(p, '#busy', 'Idle')
    await q.goto(app.url + '/shop/new')
    await Promise.all(pages.map((p, i) => form(p, names[i])))
    await Promise.all(pages.map((p) => p.click('#place')))
    await Promise.all(
      pages.map((p) =>
        p.waitForFunction(() =>
          ['Saved 1', 'Stock conflict'].includes(document.querySelector('#status').textContent),
        ),
      ),
    )
    const statuses = await Promise.all(pages.map((p) => p.textContent('#status')))
    assert.deepEqual(statuses.slice().sort(), ['Saved 1', 'Stock conflict'])
    winner = statuses.indexOf('Saved 1')
    const retry = pages[1 - winner]
    assert(await pages[winner].isDisabled('#place'))
    await text(retry, '#stock', '2')
    assert.equal(await retry.inputValue('#customer'), names[1 - winner])
    assert.equal(await retry.inputValue('#units'), '3')
    await retry.fill('#units', '2')
    await text(retry, '#due', '2000')
    await retry.click('#place')
    await text(retry, '#status', 'Retry receipt')
    await text(retry, '#stock', '0')
    assert.equal(snapshot(file).orders.length, 2)
    await retry.click('#place')
    await text(retry, '#status', 'Saved 2')
    assert(await retry.isDisabled('#place'))
    assert.deepEqual(
      app.posts
        .slice(0, 2)
        .map((p) => p.status)
        .sort(),
      [201, 409],
    )
    assert.deepEqual(
      app.posts.slice(2),
      [503, 200].map((status) => ({ customer: names[1 - winner], units: 2, status })),
    )
    assert.equal(app.peak(), 2)
    const expected = [
      names[winner] + ' / 3 / 3000 / fragile,gift',
      names[1 - winner] + ' / 2 / 2000 / fragile,gift',
    ]
    await Promise.all(pages.map((p) => journal(p, expected)))
    assert.deepEqual(pageErrors, [])
    assert.deepEqual(app.errors, [])
  } catch (e) {
    for (const p of pages)
      console.error(
        p.url(),
        await p
          .locator('body')
          .innerText()
          .catch(() => ''),
      )
    console.error(app.posts)
    throw e
  } finally {
    try {
      await browser?.close()
    } finally {
      await app.close()
    }
  }
  const persisted = snapshot(file)
  assert.deepEqual(persisted, {
    available: 0,
    tokens: 2,
    orders: [3, 2].map((units, i) => ({
      id: i + 1,
      customer: names[i === 0 ? winner : 1 - winner],
      units,
      amount: units * 1000,
      delivery: '',
      labels: 'fragile,gift',
    })),
  })
  return {
    engine: useChrome ? 'Chrome' : type.name(),
    version: browser.version(),
    concurrentRequests: app.peak(),
    posts: app.posts,
    persisted,
    pageErrors,
    checks: [
      'guard abort',
      'dirty navigation veto',
      'lazy nested layout',
      'ref and slot',
      'component model',
      'numeric input order',
      'provider write',
      'late empty select',
      'multi-select',
      'boundary recovery',
      'stock conflict',
      'idempotent retry',
      'keyed DOM identity',
      'refresh',
      'back and forward',
      'reopened database',
    ],
  }
}
const tmp = mkdtempSync(join(realpathSync(tmpdir()), 'bingox-sales-'))
try {
  const dist = prepare(tmp)
  const results = []
  for (const engine of [chromium, firefox, webkit]) {
    console.log('Testing', engine.name())
    results.push(await exercise(engine, dist, tmp))
  }
  mkdirSync('test-results', { recursive: true })
  writeFileSync('test-results/orders.json', JSON.stringify({ version, results }, null, 2) + '\n')
  console.log('All order scenarios passed')
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
