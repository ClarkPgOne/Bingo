import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { compile } from '@bingo/compiler'
import { renderToString, listBlock, element } from '@bingo/core/server'

const html = renderToString(
  () => [
    element('table', null, [
      listBlock({
        each: ['first', 'editing', 'removed'],
        by: (id) => id,
        children: () =>
          element('tr', null, [
            element('td', null, [
              element('label', null, [element('input', { value: 'saved' }, [])]),
            ]),
          ]),
      }),
      element('tfoot', null, [element('tr', null, [element('td', null, ['End'])])]),
    ]),
    element('select', { value: 1 }, [
      element('optgroup', { label: 'Sizes' }, [
        element('option', { value: 1 }, ['Small']),
        element('option', { value: 2 }, ['Large']),
      ]),
    ]),
    element('textarea', { value: '\r\nFirst\rSecond' }, []),
  ],
  { keyed: true },
)
const client = compile(
  `
  import { For, signal } from '@bingo/core'
  import { hydrate } from '@bingo/core/hydrate'
  const rows=signal(['editing','new','first'].map(id=>({id,text:signal('saved')})))
  const size=signal(1), note=signal('initial')
  const stop=hydrate(()=><>
    <table>
      <For each={rows.value} by={row=>row.id}>
        {row=><tr><td><label><input bind:value={row().text.value}/></label></td></tr>}
      </For>
      <tfoot><tr><td>End</td></tr></tfoot>
    </table>
    <select bind:value={size.value}>
      <optgroup label="Sizes">
        <option value="1">Small</option>
        <option value="2">Large</option>
      </optgroup>
    </select>
    <textarea bind:value={note.value}/>
  </>, '#list', {keyed:true})
  globalThis.editor={
    stop,
    reverse(){rows.value=rows.value.slice().reverse()},
    values(){return rows.value.map(r=>[r.id,r.text.value])},
    fields(){return [size.value,note.value]}
  }
`,
  { hydrate: true },
).code
const bundle = await build({
  stdin: { contents: client, resolveDir: process.cwd() },
  bundle: true,
  platform: 'browser',
  format: 'iife',
  target: 'es2022',
  minify: true,
  write: false,
})

export async function checkHydratedRows(browser) {
  const page = await browser.newPage()
  try {
    await page.setContent('<!doctype html><main id="list">' + html + '</main>')
    assert.equal(await page.locator('textarea').inputValue(), '\nFirst\nSecond')
    assert.equal(await page.locator('option').first().getAttribute('selected'), '')
    await page.evaluate(() => {
      window.original = ['tbody', 'tfoot', 'select', 'textarea'].map((tag) =>
        document.querySelector(tag),
      )
      document.querySelector('select').value = '2'
      document.querySelector('textarea').value = 'Draft\r\nnotes'
      const [first, editor, removed] = document.querySelectorAll('input')
      first.value = 'One'
      removed.value = 'Private'
      editor.value = 'Draft'
      editor.focus()
      editor.setSelectionRange(1, 4, 'backward')
      window.saved = editor
      window.blurs = 0
      editor.addEventListener('blur', () => window.blurs++)
    })
    await page.addScriptTag({ content: bundle.outputFiles[0].text })
    const snapshot = () =>
      page.evaluate(() => [
        window.editor.values(),
        Array.from(document.querySelectorAll('input')).indexOf(window.saved),
        window.saved === document.activeElement,
        window.saved.selectionStart,
        window.saved.selectionEnd,
        window.blurs,
      ])
    const expected = [
      ['editing', 'Draft'],
      ['new', 'saved'],
      ['first', 'One'],
    ]
    assert.deepEqual(await snapshot(), [expected, 0, true, 1, 4, 0])
    assert.deepEqual(await page.evaluate(() => window.editor.fields()), [2, 'Draft\nnotes'])
    assert.ok(await page.evaluate(() => window.original.every((node) => node?.isConnected)))
    await page.evaluate(() => window.editor.reverse())
    assert.deepEqual(await snapshot(), [expected.reverse(), 2, true, 1, 4, 0])
    assert.equal(await page.locator('table > tbody > tr').count(), 3)
    await page.locator('input').last().fill('Edited')
    assert.deepEqual(await page.evaluate(() => window.editor.values().at(-1)), [
      'editing',
      'Edited',
    ])
    await page.locator('select').selectOption('1')
    await page.locator('textarea').fill('Saved')
    assert.deepEqual(await page.evaluate(() => window.editor.fields()), [1, 'Saved'])
    await page.evaluate(() => window.editor.stop())
    assert.equal(await page.locator('#list').innerHTML(), '')
  } finally {
    await page.close()
  }
}
