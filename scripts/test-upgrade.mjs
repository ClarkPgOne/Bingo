import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { chromium, firefox, webkit } from 'playwright'
import { launchPinned } from './pinned-browsers.mjs'

// Match npm dist.integrity before executing any published code, including offline inputs.
const integrity = {
  '1.0.0': {
    bingox:
      'DbJQfsBYsbwAiLUX3lM8Pkq96v6YX5RJ3tPjbHsR5A8kDRGLuuuXG+NuMqpCIoY/c8AZGFsLfXC8ouf9JtoOfA==',
    'create-bingox':
      'NnPGUPLONoHnT1olqdcjeXfa9VYY9c+GZhIikQcnAQdRVXM97UMYayT2AGE7FWrdZQ99P2+P7GKMn0KXrpUpFw==',
  },
  '1.1.0': {
    bingox:
      'mtw1Z30Jdn1Nu57/raok16KbzZ7xxM4673HvCJpZ9NZpmDdVuB8krz9/uN1jSTPtZLA9igIYc9XKERcsmybsAg==',
    'create-bingox':
      '12gEFGtUPbYM72YSwjYsSewBo8VYH+3vssDM8FKeSgn2kUL5Yadifvpy5mEBxS784D9evmfAUzv4d3ACO9xQmw==',
  },
}
const sha512 = (bytes) => createHash('sha512').update(bytes).digest('base64')
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const { version } = json('package.json')
const scratch = mkdtempSync(join(tmpdir(), 'bingox-upgrade-'))
const candidate = resolve('dist/development/npm', version)
const starterPackages = ['bingox', '@bingox/router', '@bingox/store', '@bingox/vite-plugin']
const linkMode = (copies) => (copies ? '--install-links' : '--no-install-links')
const install = (cwd, ...files) =>
  execFileSync('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', ...files], {
    cwd,
    stdio: 'inherit',
  })

const reinstall = (cwd, ...flags) =>
  execFileSync(
    'npm',
    ['ci', ...flags, '--offline', '--no-audit', '--no-fund', '--ignore-scripts'],
    {
      cwd,
      stdio: 'inherit',
    },
  )

// Save the application revision, leaving the installed candidate in place for npm ci to replace.
function snapshot(dir) {
  const saved = dir + '-original'
  const files = readdirSync(dir).filter((file) => file !== 'node_modules' && file !== 'dist')
  mkdirSync(saved)
  for (const file of files) cpSync(join(dir, file), join(saved, file), { recursive: true })
  return () => {
    for (const file of files) {
      rmSync(join(dir, file), { recursive: true })
      cpSync(join(saved, file), join(dir, file), { recursive: true })
    }
  }
}

async function baseline(previous, name) {
  const file = name + '-' + previous + '.tgz'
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
  assert.equal(sha512(bytes), integrity[previous][name], file)
  writeFileSync(join(scratch, file), bytes)
}

function testRuntime(root, previous, stage) {
  const upgrading = stage === 'upgrade'
  const runtime = join(root, 'runtime')
  const dir = upgrading ? candidate : scratch
  const expected = upgrading ? version : previous
  const names = Object.keys(integrity[previous])
  const file = (name) => join(dir, name + '-' + expected + '.tgz')
  if (stage !== 'rollback') install(runtime, '--offline', ...names.map(file))
  if (stage !== 'baseline') reinstall(runtime)
  execFileSync('npm', ['ls', ...names], { cwd: runtime, stdio: 'inherit' })
  const lock = json(join(runtime, 'package-lock.json')).packages
  for (const name of names) {
    const path = 'node_modules/' + name
    assert.equal(json(join(runtime, path, 'package.json')).version, expected)
    // A checkout can still have the published version number. Check the actual tarball.
    assert.equal(lock[path].integrity, 'sha512-' + sha512(readFileSync(file(name))), name)
  }
  const run = (fixture) =>
    execFileSync(process.execPath, [fixture], { cwd: runtime, stdio: 'inherit' })
  run('consumer.mjs')
  if (previous === '1.1.0') run('consumer-1.1.mjs')
  if (stage === 'rollback') {
    console.log(`Restored ${previous} runtime and verified the original consumers`)
    return
  }
  const cli = join(runtime, 'node_modules/create-bingox/index.mjs')
  execFileSync(process.execPath, [cli, upgrading ? 'fresh' : 'app'], { cwd: root })
}

async function checkBrowser(engine, live, dir, invoice) {
  const browser = await launchPinned(engine)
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
    if (invoice) {
      await expectText('Standard rate: 9')
      await expectText('Invoice total: 5')
      await click('Increase quantity')
      await expectText('Invoice total: 10')
      await click('Discount')
      await expectText('Invoice total: 8')
      await click('Increase quantity')
      await expectText('Retry Error: Limit exceeded')
      await click('Reset quantity')
      await expectText('Quantity: 1')
      await click('Retry Error: Limit exceeded')
      await expectText('Invoice total: 4')
      await expectText('Standard rate: 9')
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}

function verifyInstall(dir, expected, copiedPackages) {
  execFileSync('npm', ['ls', linkMode(copiedPackages), ...starterPackages], {
    cwd: dir,
    stdio: 'inherit',
  })
  const lock = json(join(dir, 'package-lock.json')).packages
  const manifest = json(join(dir, 'package.json'))
  const dependencies = { ...manifest.dependencies, ...manifest.devDependencies }
  for (const name of starterPackages) {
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
    if (copiedPackages) {
      // A file: dependency may be cached with the right version but stale implementation.
      const source = join(dir, vendor)
      for (const file of readdirSync(source, { recursive: true })) {
        if (!/\.(js|d\.ts|css)$/.test(file)) continue
        assert.ok(
          readFileSync(join(dir, path, file)).equals(readFileSync(join(source, file))),
          name + ' stale copy of ' + file,
        )
      }
    }
  }
}

async function buildApp(root, previous, upgrading) {
  const expected = upgrading ? version : previous
  const invoice = previous === '1.1.0'
  for (const copies of [false, true]) {
    const dir = join(root, copies ? 'copied' : 'app')
    const mode = linkMode(copies)
    const restore = upgrading && snapshot(dir)
    if (upgrading) {
      rmSync(join(dir, 'vendor'), { recursive: true })
      cpSync(join(root, 'fresh/vendor'), join(dir, 'vendor'), { recursive: true })
      // This candidate-only export must disappear when the original source tree is restored.
      writeFileSync(join(dir, 'src/candidate.ts'), "export { sumBy } from 'bingox/compute'\n")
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
      reinstall(dir, mode)
      verifyInstall(dir, expected, copies)
    }
    const build = () => execFileSync('npm', ['run', 'build'], { cwd: dir, stdio: 'inherit' })
    const verify = async (live) => {
      build()
      for (const engine of [chromium, firefox, webkit])
        await checkBrowser(engine, live, dir, invoice)
      console.log(
        `Verified ${previous} starter ${upgrading ? 'after upgrade to ' + version : 'as published'} in Chromium, Firefox and WebKit, reactiveProps=${live}, install-links=${copies}`,
      )
    }
    await verify(upgrading || invoice)
    if (upgrading || invoice) {
      // Run the same consumer in snapshot mode, then restore its original configuration.
      const config = join(dir, 'vite.config.ts')
      const original = readFileSync(config, 'utf8')
      assert.ok(original.includes('hot: true'))
      writeFileSync(config, original.replace('hot: true', 'hot: true, reactiveProps: false'))
      await verify(false)
      writeFileSync(config, original)
    }
    if (restore) {
      restore()
      reinstall(dir, mode)
      verifyInstall(dir, previous, copies)
      build()
      console.log(`Restored and rebuilt ${previous} starter, install-links=${copies}`)
    }
  }
}

async function upgrade(previous) {
  await Promise.all(Object.keys(integrity[previous]).map((name) => baseline(previous, name)))
  execFileSync(
    process.execPath,
    ['scripts/verify-api.mjs', '--baseline=' + scratch, '--version=' + previous],
    {
      stdio: 'inherit',
    },
  )
  const root = join(scratch, previous)
  const runtime = join(root, 'runtime')
  mkdirSync(runtime, { recursive: true })
  writeFileSync(join(runtime, 'package.json'), '{"private":true,"type":"module"}')
  const fixture = (file) => join('tests/fixtures/upgrade', file)
  copyFileSync(fixture('consumer.mjs'), join(runtime, 'consumer.mjs'))
  if (previous === '1.1.0')
    copyFileSync(fixture('consumer-1.1.mjs'), join(runtime, 'consumer-1.1.mjs'))
  testRuntime(root, previous, 'baseline')

  // Extend the actual published starter once, then keep its sources during the upgrade.
  const app = join(root, 'app')
  const main = join(app, 'src/main.tsx')
  const components = previous === '1.1.0' ? ['Orders', 'Invoice'] : ['Orders']
  let source = readFileSync(main, 'utf8')
  for (const name of components) {
    copyFileSync(fixture(name + '.tsx'), join(app, 'src', name + '.tsx'))
    source =
      `import { ${name} } from './${name}'\n` + source.replace('</main>', `<${name} /></main>`)
  }
  writeFileSync(main, source)
  cpSync(app, join(root, 'copied'), { recursive: true })
  await buildApp(root, previous, false)

  const restoreRuntime = snapshot(runtime)
  appendFileSync(join(runtime, 'consumer.mjs'), "\nimport 'bingox/compute'\n")
  testRuntime(root, previous, 'upgrade')
  await buildApp(root, previous, true)
  restoreRuntime()
  testRuntime(root, previous, 'rollback')
}

try {
  for (const previous of Object.keys(integrity)) await upgrade(previous)
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
