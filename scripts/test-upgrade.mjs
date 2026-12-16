import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, firefox, webkit } from 'playwright'

// npm dist.integrity for both published 1.0.0 artifacts. Verify before executing either one.
const integrity = {
  bingox:
    'DbJQfsBYsbwAiLUX3lM8Pkq96v6YX5RJ3tPjbHsR5A8kDRGLuuuXG+NuMqpCIoY/c8AZGFsLfXC8ouf9JtoOfA==',
  'create-bingox':
    'NnPGUPLONoHnT1olqdcjeXfa9VYY9c+GZhIikQcnAQdRVXM97UMYayT2AGE7FWrdZQ99P2+P7GKMn0KXrpUpFw==',
}
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const { version } = json('package.json')
const scratch = mkdtempSync(join(tmpdir(), 'bingox-upgrade-'))
const runtime = join(scratch, 'runtime')
const app = join(scratch, 'app')
const candidate = resolve('dist/development/npm', version)
const install = (cwd, ...files) =>
  execFileSync('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', ...files], {
    cwd,
    stdio: 'inherit',
  })

async function baseline(name) {
  const file = name + '-1.0.0.tgz'
  let bytes
  if (process.env.BINGOX_BASELINE_DIR) {
    bytes = readFileSync(join(process.env.BINGOX_BASELINE_DIR, file))
  } else {
    const response = await fetch('https://registry.npmjs.org/' + name + '/-/' + file, {
      signal: AbortSignal.timeout(30000),
    })
    assert.ok(response.ok, file + ' HTTP ' + response.status)
    bytes = Buffer.from(await response.arrayBuffer())
  }
  assert.equal(createHash('sha512').update(bytes).digest('base64'), integrity[name], file)
  writeFileSync(join(scratch, file), bytes)
}

function testRuntime(dir, expected, starter) {
  const files = Object.keys(integrity).map((name) => join(dir, name + '-' + expected + '.tgz'))
  install(runtime, '--offline', ...files)
  for (const name of Object.keys(integrity)) {
    assert.equal(json(join(runtime, 'node_modules', name, 'package.json')).version, expected)
  }
  execFileSync(process.execPath, ['consumer.mjs'], { cwd: runtime, stdio: 'inherit' })
  const cli = join(runtime, 'node_modules/create-bingox/index.mjs')
  execFileSync(process.execPath, [cli, starter], { cwd: scratch })
}

async function checkBrowser(engine, live) {
  const fallback =
    engine === chromium &&
    !existsSync(engine.executablePath()) &&
    existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
  const browser = await engine.launch(fallback ? { channel: 'chrome' } : {})
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.setDefaultTimeout(7500)
    await page.route('**/*', (route) => {
      const path = new URL(route.request().url()).pathname
      if (path === '/') return route.fulfill({ path: join(app, 'dist/index.html') })
      if (!/^\/assets\/[\w.-]+\.(js|css)$/.test(path)) return route.abort()
      return route.fulfill({ path: join(app, 'dist', path) })
    })
    await page.goto('http://127.0.0.1/#/')
    const click = (name) => page.getByRole('button', { name, exact: true }).click()
    const expectText = (text) => page.getByText(text, { exact: true }).waitFor()
    await click('Clicks: 0')
    await expectText('Double the count is 2')
    await click('Reset')
    await expectText('Double the count is 0')
    await expectText('Guest owes 5')
    await expectText('Reminder: Guest owes 5')
    await expectText('Seats: 2')
    await page.getByLabel('Customer').fill('Ada')
    await click('Apply')
    await click('Add unit')
    await expectText('Ada owes 10')
    assert.equal(await page.locator('output').getAttribute('data-initial'), 'Guest owes 5')
    // Only destructured reads change. Explicit setup reads and props.text stay consistent.
    await expectText(live ? 'Reminder: Ada owes 10' : 'Reminder: Guest owes 5')
    await expectText(live ? 'Seats: 4' : 'Seats: 2')
    const paper = await page.getByText('Paper', { exact: true }).elementHandle()
    await click('Reverse')
    assert.deepEqual(await page.locator('li').allTextContents(), ['Ink', 'Paper'])
    assert.ok(await paper.evaluate((node) => node === document.querySelector('li:last-child')))
    await expectText('All orders')
    await click('Details')
    await expectText('Order 42 for Ada')
    await click('Back')
    await expectText('All orders')
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}

async function buildApp(expected) {
  install(app, '--prefer-offline')
  if (expected === version) {
    // Rebuild with only the refreshed lockfile and the cache populated by install.
    execFileSync('npm', ['ci', '--offline', '--no-audit', '--no-fund', '--ignore-scripts'], {
      cwd: app,
      stdio: 'inherit',
    })
  }
  for (const name of ['bingox', '@bingox/router', '@bingox/store', '@bingox/vite-plugin']) {
    assert.equal(json(join(app, 'node_modules', name, 'package.json')).version, expected, name)
  }
  await verifyBuild(expected, expected !== '1.0.0')
}

async function verifyBuild(expected, live) {
  execFileSync('npm', ['run', 'build'], { cwd: app, stdio: 'inherit' })
  for (const engine of [chromium, firefox, webkit]) await checkBrowser(engine, live)
  console.log(
    'Verified ' + expected + ' starter in Chromium, Firefox and WebKit, reactiveProps=' + live,
  )
}

try {
  await Promise.all(Object.keys(integrity).map(baseline))
  execFileSync(process.execPath, ['scripts/verify-api.mjs', '--baseline=' + scratch], {
    stdio: 'inherit',
  })
  mkdirSync(runtime)
  writeFileSync(join(runtime, 'package.json'), '{"private":true,"type":"module"}')
  copyFileSync('tests/fixtures/upgrade/consumer.mjs', join(runtime, 'consumer.mjs'))
  testRuntime(scratch, '1.0.0', 'app')
  // Extend the actual published starter before the first build, then upgrade in place.
  const main = join(app, 'src/main.tsx')
  const source = readFileSync(main, 'utf8').replace('</main>', '<Orders /></main>')
  writeFileSync(main, "import { Orders } from './Orders'\n" + source)
  copyFileSync('tests/fixtures/upgrade/Orders.tsx', join(app, 'src/Orders.tsx'))
  await buildApp('1.0.0')

  testRuntime(candidate, version, 'fresh')
  // Replace only the four vendor packages. Let npm update the old lockfile in place.
  rmSync(join(app, 'vendor'), { recursive: true })
  cpSync(join(scratch, 'fresh/vendor'), join(app, 'vendor'), { recursive: true })
  await buildApp(version)
  // Change only the Vite option to recover the old setup snapshots.
  const config = join(app, 'vite.config.ts')
  const original = readFileSync(config, 'utf8')
  assert.ok(original.includes('hot: true'))
  writeFileSync(config, original.replace('hot: true', 'hot: true, reactiveProps: false'))
  await verifyBuild(version, false)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
