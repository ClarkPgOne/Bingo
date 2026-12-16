// Exercise the built panel against live Vite state using a stand-in for the
// two DevTools APIs. No profile changes or browser extension installation.
import assert from 'node:assert/strict'
import { readFileSync, existsSync, mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
import { createServer, preview } from 'vite'

const dist = 'tools/devtools/dist/'
const manifest = JSON.parse(readFileSync(dist + 'manifest.json', 'utf8'))
assert.equal(manifest.manifest_version, 3)
assert.equal(manifest.devtools_page, 'devtools.html')
assert.ok(!manifest.permissions && !manifest.host_permissions && !manifest.content_scripts)
mkdirSync('test-results', { recursive: true })
const app = await createServer({
  root: 'examples/playground',
  server: { host: '127.0.0.1', port: 0 },
})
await app.listen()
let panel, browser
try {
  panel = await preview({
    root: 'tools/devtools',
    preview: { host: '127.0.0.1', port: 0, open: false },
  })
  const origin = 'http://127.0.0.1:' + panel.httpServer.address().port + '/'
  browser = await chromium.launch(
    existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
      ? { channel: 'chrome' }
      : {},
  )
  const page = await browser.newPage()
  const tool = await browser.newPage({ viewport: { width: 910, height: 490 } })
  const errors = []
  for (const p of [page, tool]) {
    p.on('pageerror', (err) => errors.push(err.message))
    p.setDefaultTimeout(5000)
  }
  await page.goto(app.resolvedUrls.local[0])
  let polls = 0
  let override
  await tool.exposeFunction('readJournal', async (expression) => {
    polls++
    if (expression !== 'globalThis.__BINGO_DEVTOOLS__?.()') {
      errors.push('Unexpected inspected page expression')
      return null
    }
    if (override) return override
    return page.evaluate(() => globalThis.__BINGO_DEVTOOLS__?.() ?? null)
  })
  await tool.addInitScript(() => {
    window.chrome ??= {}
    window.chrome.devtools = {
      panels: {
        create: (title, icon, url, created) => {
          window.panelInfo = { title, icon, url }
          created({
            onShown: { addListener: (fn) => (window.openPanel = fn) },
            onHidden: { addListener: (fn) => (window.hidePanel = fn) },
          })
        },
      },
      inspectedWindow: {
        eval: (expression, done) => window.readJournal(expression).then((value) => done(value)),
      },
    }
  })
  await tool.goto(origin + manifest.devtools_page)
  assert.deepEqual(await tool.evaluate(() => window.panelInfo), {
    title: 'BingoX',
    icon: '',
    url: 'index.html',
  })
  assert.equal(
    await tool.evaluate(() => {
      window.openPanel(window)
      window.hidePanel()
      return window.bingoPanelVisible
    }),
    false,
  )
  await tool.goto(origin + 'index.html')
  const status = (value) => tool.getByRole('status').filter({ hasText: value }).waitFor()
  const click = (name, p = tool) => p.getByRole('button', { name, exact: true }).click()
  const item = (name) => tool.locator('[data-event-id]').filter({ hasText: name }).first()
  const details = tool.getByRole('region', { name: 'Event details' })
  const search = tool.getByRole('searchbox', { name: 'Search events' })
  const connections = tool.getByRole('complementary', { name: 'Connections' })
  const choose = (name) => click(name, connections)
  const compact = tool.getByRole('combobox', { name: 'Connection' })
  await status('Live')
  await tool.getByText('No events yet').waitFor()
  await connections.locator('[data-root-id]').filter({ hasText: 'Counter' }).waitFor()
  const showPanel = (visible) =>
    tool.evaluate((shown) => {
      window.bingoPanelVisible = shown
      window.dispatchEvent(new Event('bingo-visibility'))
    }, visible)
  await showPanel(false)
  const hidden = polls
  await tool.waitForTimeout(850)
  assert.equal(polls, hidden, 'hidden panel still polling')
  await showPanel(true)
  await click('+', page)
  await item('double').click()
  assert.equal(await details.locator('[data-after]').textContent(), '2')
  await click('Cart', page)
  const qty = page.getByLabel('Notebook quantity', { exact: true })
  await qty.fill('2')
  await item('items[0].quantity').waitFor()
  await connections.locator('[data-root-id]').filter({ hasText: 'Cart' }).click()
  await item('subtotal').click()
  assert.equal(await details.locator('[data-before]').textContent(), '20')
  assert.equal(await details.locator('[data-after]').textContent(), '32')
  assert.ok((await details.locator('[data-inputs]').textContent()).includes('items[0].quantity'))
  await tool.screenshot({ path: 'test-results/devtools.png' })
  await click('Computed')
  await search.fill('items[0].quantity')
  assert.equal(await tool.locator('[data-event-id]').count(), 1)
  await search.fill('absent')
  await click('Reset filters')
  await click('DOM')
  await item('DOM ×').waitFor()
  await click('All')
  await click('Pause')
  await status('Paused')
  const paused = polls
  await click('Reverse', page)
  await qty.fill('3')
  await tool.waitForTimeout(850)
  assert.equal(polls, paused, 'paused panel still polling')
  await click('Resume')
  await item('items[1].quantity').click()
  assert.equal(await details.locator('[data-after]').textContent(), '3')
  await tool.setViewportSize({ width: 320, height: 650 })
  await tool.emulateMedia({ colorScheme: 'dark' })
  assert.ok(await tool.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await tool.screenshot({ path: 'test-results/devtools-narrow.png' })
  await click('Clear')
  await tool.getByText('No events yet').waitFor()
  const cleared = polls
  await tool.waitForTimeout(950)
  assert.ok(polls > cleared)
  await tool.getByText('No events yet').waitFor()
  await page.reload()
  await click('+', page)
  await item('count').waitFor()
  await click('Two-way binding', page)
  await status('Disconnected')
  override = { version: 1, session: 'bad', entries: [{ id: 1 }] }
  await status('Invalid snapshot')
  override = {
    version: 1,
    session: 'external',
    entries: [
      {
        id: 1,
        kind: 'state',
        scope: 'Page',
        name: '<b>unsafe</b>',
        before: '',
        after: '<i>hello</i>',
        inputs: [],
      },
    ],
  }
  await status('Live')
  await item('<b>unsafe</b>').waitFor()
  assert.equal(await connections.count(), 0)
  assert.equal(await details.locator('[data-after] i').count(), 0)
  assert.equal(await details.locator('[data-after]').textContent(), '<i>hello</i>')
  const latest = override.entries[0]
  override.entries = [{ ...latest, id: 2, name: 'newest' }, latest]
  await item('newest').waitFor()
  await item('<b>unsafe</b>').click()
  override.entries = override.entries.slice(0, 1)
  await item('<b>unsafe</b>').waitFor({ state: 'detached' })
  await item('newest').waitFor()
  // Same label, independent event streams and a third connection with no events yet.
  await tool.setViewportSize({ width: 910, height: 490 })
  const owned = (id, rootId, after) => ({
    ...latest,
    id,
    rootId,
    scope: 'Editor',
    name: 'selection',
    after,
  })
  override = {
    version: 1,
    session: 'scopes',
    totalRoots: 3,
    roots: [21, 22, 23].map((id) => ({ id, scope: 'Editor' })),
    entries: [owned(13, 22, 'second'), owned(12, 21, 'first')],
  }
  await choose('Editor #23')
  await tool.getByText('Waiting for updates').waitFor()
  await choose('Editor #21')
  await details.locator('[data-after]').filter({ hasText: 'first' }).waitFor()
  assert.equal(await tool.locator('[data-event-id]').count(), 1)
  override.entries.unshift(owned(14, 22, 'incoming'))
  await connections.locator('[data-root-id="22"] .count').filter({ hasText: '2' }).waitFor()
  assert.equal(await details.locator('[data-after]').textContent(), 'first')
  await tool.screenshot({ path: 'test-results/devtools-connections.png' })
  await tool.setViewportSize({ width: 320, height: 650 })
  assert.equal(await compact.inputValue(), '21')
  await compact.selectOption('22')
  await details.locator('[data-after]').filter({ hasText: 'incoming' }).waitFor()
  assert.equal(await tool.locator('[data-event-id]').count(), 2)
  override.roots = override.roots.filter((root) => root.id !== 22)
  override.totalRoots = 2
  override.entries = override.entries.filter((entry) => entry.rootId !== 22)
  await details.locator('[data-after]').filter({ hasText: 'first' }).waitFor()
  assert.equal(await compact.inputValue(), '0')
  assert.ok(await tool.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  override.entries = [owned(15, 22, 'unknown owner')]
  await status('Invalid snapshot')
  assert.equal(await connections.count(), 0)
  assert.equal(await details.count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'DevTools panel, live cart, scoped updates, filtering, pause, clearing, reload and validation OK',
  )
} finally {
  await browser?.close()
  await panel?.close()
  await app.close()
}
