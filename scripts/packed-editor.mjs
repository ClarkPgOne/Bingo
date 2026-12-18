import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'
import { launchPinned } from './pinned-browsers.mjs'

// Build inside the installed starter. The compiler, store and runtime must
// resolve through its package graph, even for the server renderer.
async function build(target) {
  const write = (name, code) => writeFileSync(join(target, name), code)
  const run = (...args) => execFileSync('npm', args, { cwd: target, stdio: 'inherit' })
  const script = (dir) => {
    const files = readdirSync(join(target, dir)).filter((file) => /\.m?js$/.test(file))
    assert.equal(files.length, 1)
    return join(target, dir, files[0])
  }
  copyFileSync('examples/order-editor/Orders.tsx', join(target, 'src/Orders.tsx'))
  write(
    'vite.config.ts',
    `
    import {defineConfig} from 'vite'
    import bingox from '@bingox/vite-plugin'
    export default defineConfig(({mode})=>({
      plugins: [bingox({server:true, hydrate:mode==='hydrate'})]
    }))
  `,
  )
  write(
    'src/server.ts',
    `
    import Orders from './Orders'
    import {renderToString} from 'bingox/server'
    export const markup = renderToString(Orders)
  `,
  )
  write(
    'src/main.tsx',
    `
    import Orders from './Orders'
    import {mount} from 'bingox'
    import {hydrate} from 'bingox/hydrate'
    const attach = import.meta.env.MODE==='hydrate' ? hydrate : mount
    Object.assign(window, { dispose: attach(Orders, '#app') })
  `,
  )
  run('run', 'build')
  run('run', 'build', '--', '--mode', 'hydrate', '--outDir', 'client')
  run('run', 'build', '--', '--ssr', 'src/server.ts', '--outDir', 'server')
  const { markup } = await import(pathToFileURL(script('server')))
  assert.match(markup, /Print quantity/)
  assert.match(markup, /\$30\.00/)
  return { markup, mount: script('dist/assets'), hydrate: script('client/assets') }
}

async function check(page, app, mode) {
  const hydrating = mode === 'hydrate'
  const html = '<!doctype html><div id="app">' + (hydrating ? app.markup : '') + '</div>'
  await page.route('**/*', (route) => route.fulfill({ contentType: 'text/html', body: html }))
  await page.goto('http://127.0.0.1/orders')
  // The server may finish after an aborted save. Keep each request controllable.
  await page.evaluate(() => {
    window.requests = []
    window.fetch = (url, init) =>
      new Promise((resolve) => {
        window.requests.push({
          url,
          method: init.method,
          order: JSON.parse(init.body),
          signal: init.signal,
          finish: (status) => resolve(new Response(null, { status })),
        })
      })
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  const quantity = page.getByLabel('Print quantity')
  const price = page.getByLabel('Price per print')
  const note = page.getByLabel('Delivery note')
  const total = page.locator('output')
  const status = page.locator('span[role="status"]')
  const submit = () => page.locator('form').evaluate((form) => form.requestSubmit())
  if (!hydrating) await page.addScriptTag({ path: app.mount, type: 'module' })
  await quantity.fill('3')
  const original = await quantity.elementHandle()
  if (hydrating) await page.addScriptTag({ path: app.hydrate, type: 'module' })
  await page.waitForFunction(() => typeof window.dispose === 'function')
  assert.ok(await original.evaluate((node) => document.activeElement === node && node.isConnected))
  assert.equal(await total.textContent(), '$42.50')
  await price.fill('14.50')
  await page.getByLabel('Frame quantity').fill('3')
  assert.equal(await total.textContent(), '$58.50')
  await quantity.fill('0')
  assert.ok(await quantity.evaluate((node) => !node.validity.valid))
  assert.equal(await total.textContent(), '$58.50')
  await quantity.fill('3')
  await note.fill('Leave at desk')
  await submit()
  assert.ok(await button('Saving').isDisabled())
  assert.deepEqual(
    await page.evaluate(() => {
      const { url, method, order } = window.requests[0]
      return { url, method, order }
    }),
    {
      url: '/api/orders',
      method: 'POST',
      order: {
        account: 'North',
        order: 'A',
        note: 'Leave at desk',
        lines: [
          { name: 'Prints', units: 3, cents: 1450 },
          { name: 'Frames', units: 3, cents: 500 },
        ],
      },
    },
  )

  await button('Switch account').click()
  assert.equal(await original.evaluate((node) => node.isConnected), false)
  assert.ok(await page.evaluate(() => window.requests[0].signal.aborted))
  assert.equal(await total.textContent(), '$30.00')
  assert.equal(await note.inputValue(), '')
  await note.fill('South only')
  await submit()
  await page.evaluate(() => window.requests[1].finish(503))
  assert.equal(await status.textContent(), 'Could not save')
  await quantity.fill('0')
  await button('Retry').click()
  assert.equal(await page.evaluate(() => window.requests.length), 2)
  await quantity.fill('2')
  await button('Retry').click()
  await page.evaluate(() => {
    window.requests[2].finish(200)
    window.requests[0].finish(200)
  })
  assert.equal(await status.textContent(), 'Saved $30.00')
  await button('Switch account').click()
  assert.equal(await note.inputValue(), 'Leave at desk')
  assert.equal(await status.textContent(), '')
  await button('Switch order').click()
  assert.ok(page.url().endsWith('?order=B'))
  assert.equal(await note.inputValue(), '')
  await page.evaluate(() => history.back())
  await page.getByRole('heading', { name: 'North / Order A' }).waitFor()
  assert.equal(await note.inputValue(), 'Leave at desk')
  assert.equal(await total.textContent(), '$58.50')

  // Keep switching between the same records. A stale subscription or scope
  // must not append storage slots, duplicate handlers or leak a previous draft.
  const count = await page.evaluate(() => sessionStorage.length)
  assert.ok(count > 0)
  await button('Switch account').evaluate(async (button) => {
    for (let i = 0; i < 60; i++) {
      button.click()
      await Promise.resolve()
      const expected = i % 2 ? '$58.50' : '$30.00'
      if (document.querySelector('output')?.textContent !== expected)
        throw Error('Stale draft at switch ' + i)
    }
  })
  assert.equal(await page.evaluate(() => sessionStorage.length), count)
  await submit()
  assert.equal(await page.evaluate(() => window.requests.length), 4)
  await page.evaluate(() => window.dispose())
  assert.ok(await page.evaluate(() => window.requests[3].signal.aborted))
  assert.equal(await page.locator('#app').innerHTML(), '')
}

export async function checkPackedEditor(target) {
  const app = await build(target)
  for (const engine of [chromium, firefox, webkit]) {
    const browser = await launchPinned(engine)
    try {
      for (const mode of ['mount', 'hydrate']) {
        const page = await browser.newPage()
        page.setDefaultTimeout(7500)
        const errors = []
        page.on('pageerror', (error) => errors.push(error.message))
        await check(page, app, mode)
        assert.deepEqual(errors, [])
        await page.close()
        console.log(
          engine.name(),
          mode,
          'packed editor, focus, history, saves and 60 account switches passed',
        )
      }
    } finally {
      await browser.close()
    }
  }
}
