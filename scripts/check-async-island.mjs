import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { compile } from '@bingo/compiler'

// Exercise the actual JSX transforms for both server and browser code.
async function bundle(source, server) {
  const result = await build({
    stdin: {
      contents: compile(source, server ? { server: true } : { hydrate: true }).code,
      resolveDir: process.cwd(),
    },
    bundle: true,
    platform: server ? 'node' : 'browser',
    format: server ? 'esm' : 'iife',
    target: 'es2022',
    minify: true,
    write: false,
  })
  return result.outputFiles[0].text
}

const source = await bundle(
  `
import { asyncComponent, renderToStringAsync } from '@bingo/core/server'
const Label = asyncComponent(
  async (props) => props.caption,
  caption => <span>{caption}</span>
)
const Section = asyncComponent(
  async () => 'Ready',
  status => (
    <section>
      <button type="button"><Label caption="A & B" /></button>
      <input name="draft" value="start" />
      <output>{status}</output>
    </section>
  )
)
export const snapshot = renderToStringAsync(() => <Section />)
`,
  true,
)
const { snapshot } = await import(
  'data:text/javascript;base64,' + Buffer.from(source).toString('base64')
)
const html = await snapshot
assert.ok(html.includes('<span>A &amp; B</span>'), html)
const client = await bundle(
  `
import {signal} from '@bingo/core'
import {hydrate} from '@bingo/core/hydrate'
import {activateWhenVisible} from '@bingo/core/island'
const host=document.querySelector('main')
const draft=signal('start')
const clicks=signal(0)
const log=[]
const pending=new Promise(resolve=>{window.resume=resolve})
const island=activateWhenVisible(host,async()=>{
  await pending
  return {default:root=>hydrate(()=>
    <section>
      <button type="button" onClick={()=>{log.push('click'); clicks.value++}}><span>A &amp; B</span></button>
      <input name="draft" bind:value={draft.value} onInput={()=>log.push('input')} />
      <output>{clicks.value ? draft.value+' '+clicks.value : 'Ready'}</output>
    </section>,root)}
},{replay:true})
window.events=log
window.island=island
`,
  false,
)

export async function checkAsyncIsland(browser) {
  const page = await browser.newPage()
  try {
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.setContent('<!doctype html><main>' + html + '</main>')
    await page.addScriptTag({ content: client })
    await page.locator('span').click()
    await page.locator('input').fill('Edited')
    await page.locator('span').click()
    assert.equal(await page.locator('output').textContent(), 'Ready')
    assert.deepEqual(await page.evaluate(() => window.events), [])
    await page.evaluate(async () => {
      window.original = document.querySelector('input')
      window.original.focus()
      window.original.setSelectionRange(1, 3)
      window.resume()
      await window.island.ready
    })
    assert.deepEqual(
      await page.evaluate(() => [
        window.events,
        document.querySelector('input') === window.original,
        window.original.selectionStart,
        window.original.selectionEnd,
        window.original.value,
        document.querySelector('output').textContent,
      ]),
      [['click', 'input', 'click'], true, 1, 3, 'Edited', 'Edited 2'],
    )
    await page.locator('button').click()
    assert.equal(await page.locator('output').textContent(), 'Edited 3')
    await page.evaluate(() => window.island.dispose())
    assert.equal(await page.locator('main').innerHTML(), '')
    assert.deepEqual(errors, [])
  } finally {
    await page.close()
  }
}
