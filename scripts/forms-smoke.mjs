import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { build } from 'esbuild'
import { compile } from '@bingox/compiler'
import { chromium, firefox, webkit } from 'playwright'

const jsx = `
  import { action } from 'bingox/async'
  import { sumBy } from 'bingox/compute'
  import { Remember, remember } from 'bingox/memory'
  function Login() {
    let password = ''
    return <input aria-label="Password" type="password" bind:value={password} debounce={0}/>
  }
  function Filters() {
    let items = remember([{amount: 1205, quantity: 1}], {key:'smoke'})
    const total = sumBy(items, line => line.amount * line.quantity)
    const save = action(async () => total)
    let values = ['a&b']
    let text = 'start'
    let account = 'one'
    return <fieldset>
      <select aria-label="Tags" multiple bind:values={values}>
        <option value="a&b">First</option>
        <optgroup label="More"><option value="last">Last</option></optgroup>
      </select>
      <textarea aria-label="Search" bind:committed={text} />
      <output>{values.join(',')}|{text}</output>
      <input aria-label="Unit price" bind:money={items[0].amount} currency="USD"/>
      <input aria-label="Quantity" bind:number={items[0].quantity} min="1"/>
      <strong>{total}</strong>
      <button action={save} pending="Working">Save</button>
      <span>{save.data}</span>
      <Remember id={account}><Login/></Remember>
      <button onClick={() => (account = account === 'one' ? 'two' : 'one')}>Switch</button>
    </fieldset>
  }
`

async function bundle(source, options, entry) {
  const { outputFiles } = await build({
    stdin: {
      contents: compile(source, options).code + '\n' + entry,
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: 'iife',
    target: 'es2022',
    write: false,
  })
  return outputFiles[0].text
}

const server = await bundle(
  jsx,
  { server: true },
  `
  import {renderToString} from 'bingox/server'
  document.querySelector('main').innerHTML = renderToString(Filters)
`,
)
const client = await bundle(
  jsx,
  { hydrate: true },
  `
  import {hydrate} from 'bingox/hydrate'
  window.dispose = hydrate(Filters,'main')
`,
)
const direct = await bundle(
  jsx,
  {},
  `
  import {mount} from 'bingox'
  window.dispose = mount(Filters,'main')
`,
)

const chrome = existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
for (const engine of [chromium, firefox, webkit]) {
  const browser = await engine.launch(chrome && engine === chromium ? { channel: 'chrome' } : {})
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    for (const hydrating of [false, true]) {
      await page.setContent('<!doctype html><main></main>')
      await page.addScriptTag({ content: hydrating ? server : direct })
      assert.equal(await page.getByLabel('Password').getAttribute('value'), null)
      const output = () => page.locator('output').textContent()
      assert.equal(await output(), 'a&b|start')
      assert.equal(await page.locator('select').inputValue(), 'a&b')
      await page.selectOption('select', ['last'])
      await page.fill('textarea', 'draft')
      const amount = page.getByLabel('Unit price')
      assert.equal(await amount.inputValue(), '$12.05')
      const original = await amount.elementHandle()
      await amount.fill('14.50')
      if (hydrating) await page.addScriptTag({ content: client })
      assert.ok(await original.evaluate((node) => node.isConnected))
      assert.equal(
        await page.locator('strong').textContent(),
        '1450',
        JSON.stringify({
          engine: engine.name(),
          hydrating,
          value: await amount.inputValue(),
          errors,
        }),
      )
      await page.getByLabel('Quantity').fill('2')
      assert.equal(await amount.inputValue(), '$14.50')
      assert.equal(await page.locator('strong').textContent(), '2900')
      await page.getByRole('button', { name: 'Save' }).click()
      assert.equal(await page.locator('span').textContent(), '2900')
      assert.equal(await output(), 'last|draft')
      await page.selectOption('select', ['last', 'a&b'])
      assert.equal(await output(), 'a&b,last|draft')
      // Exercise composition event order with a controlled draft. No OS keyboard is involved.
      await page.locator('textarea').evaluate((node) => {
        node.dispatchEvent(new CompositionEvent('compositionstart'))
        node.value = 'caf'
        node.dispatchEvent(new InputEvent('input', { isComposing: true }))
      })
      assert.equal(await output(), 'a&b,last|draft')
      await page.locator('textarea').evaluate((node) => {
        node.value = 'café'
        node.dispatchEvent(new CompositionEvent('compositionend'))
      })
      assert.equal(await output(), 'a&b,last|café')
      const password = page.getByLabel('Password')
      const toggle = page.getByRole('button', { name: 'Switch' })
      await password.fill('test-only')
      await toggle.click()
      assert.equal(await password.inputValue(), '')
      await toggle.click()
      assert.equal(await password.inputValue(), '')
      await page.evaluate(() => window.dispose())
    }
    assert.deepEqual(errors, [])
    console.log(
      engine.name() + ' forms, memory, aggregates and actions passed for mount and hydration',
    )
  } finally {
    await browser.close()
  }
}
