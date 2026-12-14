import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { chromium, firefox, webkit } from 'playwright'
import { start } from '../examples/server/preview-static.mjs'
import { validatePages } from '../examples/server/static.mjs'

const pages = [
  ['clay.html', 'clay', 'Burnt clay'],
  ['ink.html', 'ink', 'Midnight ink'],
  ['index.html', 'moss', 'Moss green'],
]
const index = { file: 'index.html' }
for (const file of [
  '../x.html',
  'a/b.html',
  'a\\b.html',
  '/x.html',
  '%2e.html',
  'a.html?q',
  'x.js',
]) {
  assert.throws(() => validatePages([index, { file }]), /Invalid static page/)
}
assert.throws(() => validatePages([index, index]), /Duplicate/)
assert.throws(() => validatePages([]), /Missing index/)

const output = new URL('../examples/server/dist/static/', import.meta.url)
assert.deepEqual((await readdir(output)).sort(), ['assets', ...pages.map(([file]) => file).sort()])
const assets = await readdir(new URL('assets/', output))
for (const file of assets) assert.match(file, /^[\w-]+\.(js|css)$/)

async function checkBrowser(engine, origin) {
  const chrome = existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  const browser = await engine.launch(engine === chromium && chrome ? { channel: 'chrome' } : {})
  try {
    const plain = await browser.newPage({ javaScriptEnabled: false })
    plain.setDefaultTimeout(6000)
    await plain.goto(origin)
    for (const [file, id, label] of pages) {
      await plain.getByRole('link', { name: label }).click()
      await plain.waitForURL(origin + file)
      assert.equal(await plain.locator('header').getAttribute('data-finish'), id)
      assert.equal(await plain.locator('nav [aria-current="page"]').textContent(), label)
      assert.equal(await plain.locator('button:disabled').count(), 2)
    }
    await plain.close()

    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    page.setDefaultTimeout(6500)
    const errors = []
    const requests = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('request', (req) => requests.push(req.url()))
    page.on('response', (res) => {
      if (res.status() >= 400) errors.push(res.url())
    })
    await page.goto(origin + 'clay.html', { waitUntil: 'networkidle' })
    const activations = () => requests.filter((url) => /\/assets\/activate-[\w-]+\.js$/.test(url))
    const plus = page.getByRole('button', { name: 'Add one' })
    const output = await page.locator('output').elementHandle()
    assert.equal(await plus.isDisabled(), true)
    assert.equal(activations().length, 0)
    await page.getByRole('link', { name: /Estimate a set/ }).click()
    await plus.click()
    assert.equal(activations().length, 1)
    assert.equal(await page.locator('output').textContent(), '$36')
    assert.ok(await output.evaluate((node) => node === document.querySelector('output')))
    assert.ok(
      requests.filter((url) => url.startsWith('http')).every((url) => url.startsWith(origin)),
    )
    assert.deepEqual(errors, [])
    console.log(engine.name() + ' static HTML, no-script links and delayed hydration OK')
  } finally {
    await browser.close()
  }
}

// Exercise a nested deployment to catch absolute links and root-only asset URLs.
const server = await start(0, '/catalog/')
try {
  const origin = server.resolvedUrls.local[0]
  assert.ok(origin.endsWith('/catalog/'))
  for (const [file, id] of pages) {
    const response = await fetch(origin + file)
    assert.equal(response.status, 200)
    const html = await response.text()
    assert.ok(html.includes('<header data-finish="' + id + '">'))
    assert.ok(html.includes('<output aria-live="polite">$18</output>'))
    assert.doesNotMatch(html, /<!--page-->|\?finish=|@bingo\/core\/server|\s(?:href|src)="\//)
  }
  for (const path of [
    'missing.html',
    'src/boot.ts',
    'server/entry-server.mjs',
    '.vite/manifest.json',
  ]) {
    assert.equal((await fetch(origin + path)).status, 404, path)
  }
  for (const engine of process.argv.includes('--all') ? [chromium, firefox, webkit] : [chromium]) {
    await checkBrowser(engine, origin)
  }
} finally {
  await server.close()
}
