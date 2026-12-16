import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium, firefox, webkit } from 'playwright'
import { compile } from '@bingox/compiler'

// Exercise production JSX, the packaged router and the actual browser history stack.
const example = `
  import { mount, onCleanup } from 'bingox'
  import { createRouter } from '@bingox/router'
  import { queryParam } from 'bingox/forms'

  function Filter() {
    let tab = queryParam('tab', '', {mode})
    return <input aria-label="Tab" bind:value={tab}/>
  }

  let router, resume, attempt
  const audit = { guards: 0, aborted: 0, disposed: 0 }
  const mode = location.hash ? 'hash' : 'history'
  const routes = {
    '/teams/:team': {
      layout(props) {
        onCleanup(() => audit.disposed++)
        return (
          <section>
            <h1>{props.params.team + ' / ' + props.query.get('tab')}</h1>
            <input aria-label="Draft" />
            <Filter/>
            {props.children}
          </section>
        )
      },
      children: {
        '': () => <h2>Overview</h2>,
        'items/:id': ({ params }) => <h2>{'Item ' + params.id}</h2>,
      },
    },
  }

  function App() {
    router = createRouter(routes, {
      mode,
      base: mode === 'history' ? '/shop' : '/',
      async beforeEach(to, from, signal) {
        audit.guards++
        if (to.query.get('tab') === 'denied') return false
        if (to.path === '/review') {
          signal.addEventListener('abort', () => audit.aborted++, { once: true })
          return new Promise(resolve => { resume = resolve })
        }
        return true
      },
    })
    return (
      <main>
        <button onClick={() => { attempt = router.navigate('/review') }}>Review</button>
        <button onClick={() => router.navigate('/teams/ops/items/a%2Fb?tab=stock')}>Stock</button>
        <output>{router.pending ? 'Loading' : 'Ready'}</output>
        <router.View />
      </main>
    )
  }
  export const dispose = mount(App, '#root')
  export const state = () => ({ ...audit, url: router.url })
  export async function release() {
    resume('/unexpected')
    return await attempt
  }
`

const result = await build({
  stdin: {
    contents: compile(example, { filename: 'router-smoke.jsx' }).code,
    resolveDir: process.cwd(),
  },
  platform: 'browser',
  target: 'es2022',
  format: 'iife',
  globalName: 'shop',
  bundle: true,
  minify: true,
  write: false,
})

async function launch(engine) {
  try {
    return await engine.launch()
  } catch (error) {
    const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    if (engine !== chromium || !existsSync(chrome)) throw error
    return chromium.launch({ channel: 'chrome' })
  }
}

async function check(browser, mode) {
  const page = await browser.newPage()
  try {
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.setDefaultTimeout(7500)
    await page.route('**/*', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="utf-8"><div id="root"></div>',
      }),
    )
    const prefix = 'http://127.0.0.1' + (mode === 'hash' ? '/index.html#' : '/shop')
    const start = '/teams/ops?tab=all'
    const item = '/teams/ops/items/a%2Fb?tab=stock'
    await page.goto(prefix + start)
    await page.addScriptTag({ content: result.outputFiles[0].text })
    const heading = (name) => page.getByRole('heading', { name, exact: true }).waitFor()
    const button = (name) => page.getByRole('button', { name, exact: true }).click()
    const draft = page.getByRole('textbox', { name: 'Draft' })
    const state = () => page.evaluate(() => shop.state())
    const tab = page.getByLabel('Tab', { exact: true })
    await heading('Overview')
    await heading('ops / all')
    const original = await draft.elementHandle()
    assert.equal(await tab.inputValue(), 'all')
    await draft.fill('Keep this draft')

    await button('Review')
    await page.getByText('Loading', { exact: true }).waitFor()
    assert.equal(page.url(), prefix + start)
    await button('Stock')
    await heading('Item a/b')
    await heading('ops / stock')
    assert.equal(await page.evaluate(() => shop.release()), false)
    assert.equal((await state()).aborted, 1)
    assert.equal(await tab.inputValue(), 'stock')
    assert.equal(page.url(), prefix + item)

    await page.evaluate(() => history.back())
    await heading('Overview')
    await heading('ops / all')
    assert.equal(page.url(), prefix + start)
    await page.evaluate(() => history.forward())
    await heading('Item a/b')
    await heading('ops / stock')
    assert.equal((await state()).url, item)
    assert.equal(await draft.evaluate((node, saved) => node === saved, original), true)
    assert.equal(await draft.inputValue(), 'Keep this draft')
    assert.equal((await state()).disposed, 0)

    await tab.fill('active')
    await heading('ops / active')
    assert.equal((await state()).url, item.replace('stock', 'active'))
    assert.equal(await tab.evaluate((node) => node === document.activeElement), true)
    await tab.fill('denied')
    await page.waitForFunction(
      () => document.querySelector('[aria-label="Tab"]').value === 'active',
    )
    assert.equal(page.url(), prefix + item.replace('stock', 'active'))
    assert.equal((await state()).disposed, 0)

    // Dispose during a guard, then traverse with the listeners removed.
    await button('Review')
    await page.getByText('Loading', { exact: true }).waitFor()
    await page.evaluate(() => shop.dispose())
    assert.equal(await page.evaluate(() => shop.release()), false)
    assert.equal(await page.locator('#root').evaluate((node) => node.childNodes.length), 0)
    const stopped = await state()
    assert.equal(stopped.aborted, 2)
    assert.equal(stopped.disposed, 1)
    await page.evaluate((mode) => {
      const event = mode === 'hash' ? 'hashchange' : 'popstate'
      window.addEventListener(
        event,
        () => {
          document.body.dataset.traversed = 'yes'
        },
        { once: true },
      )
      history.back()
    }, mode)
    await page.locator('body[data-traversed="yes"]').waitFor({ state: 'attached' })
    assert.equal(page.url(), prefix + start)
    assert.deepEqual(await state(), stopped)
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}

for (const engine of [chromium, firefox, webkit]) {
  const browser = await launch(engine)
  try {
    for (const mode of ['hash', 'history']) {
      await check(browser, mode)
      console.log(
        engine.name(),
        mode,
        'nested layouts, async cancellation, Back, Forward and disposal OK',
      )
    }
  } finally {
    await browser.close()
  }
}
