import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { build } from 'esbuild'
import { compile } from '@bingo/compiler'
import { chromium, firefox, webkit } from 'playwright'

const jsx = `
  function Filters() {
    let values = ['a&b']
    let text = 'start'
    return <fieldset>
      <select aria-label="Tags" multiple bind:values={values}>
        <option value="a&b">First</option>
        <optgroup label="More"><option value="last">Last</option></optgroup>
      </select>
      <textarea aria-label="Search" bind:committed={text} />
      <output>{values.join(',')}|{text}</output>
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
  import {renderToString} from '@bingo/core/server'
  document.querySelector('main').innerHTML = renderToString(Filters)
`,
)
const client = await bundle(
  jsx,
  { hydrate: true },
  `
  import {hydrate} from '@bingo/core/hydrate'
  window.dispose = hydrate(Filters,'main')
`,
)
const direct = await bundle(
  jsx,
  {},
  `
  import {mount} from '@bingo/core'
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
      const output = () => page.locator('output').textContent()
      assert.equal(await output(), 'a&b|start')
      assert.equal(await page.locator('select').inputValue(), 'a&b')
      await page.selectOption('select', ['last'])
      await page.fill('textarea', 'draft')
      if (hydrating) await page.addScriptTag({ content: client })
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
      await page.evaluate(() => window.dispose())
    }
    assert.deepEqual(errors, [])
    console.log(
      engine.name() + ' multiple selection and composed input passed for mount and hydration',
    )
  } finally {
    await browser.close()
  }
}
