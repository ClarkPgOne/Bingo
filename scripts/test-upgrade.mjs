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
const copied = join(scratch, 'copied')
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

async function checkBrowser(engine, live, dir) {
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
      if (path === '/') return route.fulfill({ path: join(dir, 'dist/index.html') })
      if (!/^\/assets\/[\w.-]+\.(js|css)$/.test(path)) return route.abort()
      return route.fulfill({ path: join(dir, 'dist', path) })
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

function verifyInstall(dir, expected, copiedPackages) {
  const lock = json(join(dir, 'package-lock.json')).packages
  const manifest = json(join(dir, 'package.json'))
  const dependencies = { ...manifest.dependencies, ...manifest.devDependencies }
  for (const name of ['bingox', '@bingox/router', '@bingox/store', '@bingox/vite-plugin']) {
    const dependency = dependencies[name]
    assert.match(dependency, /^file:vendor\//)
    const path = 'node_modules/' + name
    const entry = lock[path]
    const vendor = dependency.slice('file:'.length)
    assert.equal(Boolean(entry.link), !copiedPackages, name + ' lock layout')
    assert.equal(entry.resolved, copiedPackages ? dependency : vendor, name + ' source')
    assert.equal((entry.link ? lock[vendor] : entry).version, expected, name + ' lock version')
    assert.equal(
      json(join(dir, path, 'package.json')).version,
      expected,
      name + ' installed version',
    )
  }
}

async function buildApp(expected) {
  const upgrading = expected === version
  for (const dir of [app, copied]) {
    const copies = dir === copied
    const mode = copies ? '--install-links' : '--no-install-links'
    if (upgrading) {
      rmSync(join(dir, 'vendor'), { recursive: true })
      cpSync(join(scratch, 'fresh/vendor'), join(dir, 'vendor'), { recursive: true })
      if (copies) {
        // npm can reuse stale copies when only the contents of a file: directory change.
        // Transition through links to refresh those entries without deleting the lockfile.
        install(dir, '--prefer-offline', '--no-install-links')
        verifyInstall(dir, expected, false)
      }
    }
    install(dir, '--prefer-offline', mode)
    verifyInstall(dir, expected, copies)
    if (upgrading) {
      execFileSync(
        'npm',
        ['ci', mode, '--offline', '--no-audit', '--no-fund', '--ignore-scripts'],
        {
          cwd: dir,
          stdio: 'inherit',
        },
      )
      verifyInstall(dir, expected, copies)
    }
    await verifyBuild(dir, expected, upgrading)
  }
}

async function verifyBuild(dir, expected, live) {
  execFileSync('npm', ['run', 'build'], { cwd: dir, stdio: 'inherit' })
  for (const engine of [chromium, firefox, webkit]) await checkBrowser(engine, live, dir)
  console.log(
    `Verified ${expected} starter in Chromium, Firefox and WebKit, reactiveProps=${live}, install-links=${dir === copied}`,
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
  cpSync(app, copied, { recursive: true })
  await buildApp('1.0.0')

  testRuntime(candidate, version, 'fresh')
  await buildApp(version)
  // Change only the Vite option to recover the old setup snapshots.
  for (const dir of [app, copied]) {
    const config = join(dir, 'vite.config.ts')
    const original = readFileSync(config, 'utf8')
    assert.ok(original.includes('hot: true'))
    writeFileSync(config, original.replace('hot: true', 'hot: true, reactiveProps: false'))
    await verifyBuild(dir, version, false)
  }
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
