// Optional end-to-end test against Playwright's full Chromium. The default
// panel test also works with Chrome installations that block extension flags.
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright'
import { browserDetails } from './pinned-browsers.mjs'
import { createServer } from 'vite'

async function waitFor(read, description) {
  const deadline = Date.now() + 10000
  do {
    const result = await read()
    if (result) return result
    await sleep(150)
  } while (Date.now() < deadline)
  throw Error('Timed out waiting for ' + description)
}

// DevTools itself and its extension frames do not appear in context.pages().
// Send one command per short-lived session to targets in this test profile.
async function evaluate(client, targetId, expression) {
  const { sessionId } = await client.send('Target.attachToTarget', { targetId, flatten: false })
  let timer, listener
  try {
    const message = JSON.stringify({
      id: 1,
      method: 'Runtime.evaluate',
      params: { expression, returnByValue: true, awaitPromise: true },
    })
    const response = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(Error('DevTools did not respond')), 5000)
      listener = (event) => {
        if (event.sessionId !== sessionId) return
        const reply = JSON.parse(event.message)
        if (reply.id === 1) resolve(reply)
      }
      client.on('Target.receivedMessageFromTarget', listener)
      client.send('Target.sendMessageToTarget', { sessionId, message }).catch(reject)
    })
    if (response.error) throw Error(response.error.message)
    if (response.result.exceptionDetails)
      throw Error(
        response.result.exceptionDetails.exception?.description || 'DevTools evaluation failed',
      )
    return response.result.result.value
  } finally {
    clearTimeout(timer)
    client.off('Target.receivedMessageFromTarget', listener)
    await client.send('Target.detachFromTarget', { sessionId })
  }
}

const ext = resolve('tools/devtools/dist')
const app = await createServer({
  root: 'examples/playground',
  server: { host: '127.0.0.1', port: 0 },
})
let context
try {
  await app.listen()
  context = await chromium.launchPersistentContext('', {
    headless: true,
    channel: 'chromium',
    executablePath: process.env.BINGO_TEST_CHROMIUM,
    args: [
      '--load-extension=' + ext,
      '--disable-extensions-except=' + ext,
      '--auto-open-devtools-for-tabs',
    ],
  })
  const page = context.pages()[0]
  const client = await context.newCDPSession(page)
  const { product } = await client.send('Browser.getVersion')
  browserDetails('chromium-full', product.split('/')[1])
  await page.goto(app.resolvedUrls.local[0])
  await page.getByRole('button', { name: 'Cart', exact: true }).click()
  const quantity = page.getByLabel('Notebook quantity', { exact: true })
  await quantity.fill('2')
  const target = (filter, description) =>
    waitFor(async () => {
      const { targetInfos } = await client.send('Target.getTargets')
      return targetInfos.find((t) => filter(t.url))
    }, description)
  const tools = await target((url) => url.startsWith('devtools:'), 'DevTools window')
  const registration = await target(
    (url) => url.startsWith('chrome-extension://') && url.endsWith('/devtools.html'),
    'BingoX DevTools registration',
  )
  // This internal tab selector is specific to the pinned Chromium test build.
  await waitFor(
    () =>
      evaluate(
        client,
        tools.targetId,
        `(async ()=>{
    const UI=await import('./ui/legacy/legacy.js')
    const tabs=UI.InspectorView.InspectorView.instance().tabbedPane
    const id=tabs.tabIds().find(id=>id.includes('extension')||id.includes('BingoX'))
    if(id)tabs.selectTab(id,true)
    return id
  })()`,
      ),
    'BingoX tab',
  )
  const panelURL = new URL('index.html', registration.url).href
  const panel = await target((url) => url === panelURL, 'BingoX panel')
  async function checkSubtotal(before, after) {
    const details = await waitFor(async () => {
      const values = await evaluate(
        client,
        panel.targetId,
        `(async ()=>{
        const row=[...document.querySelectorAll('[data-event-id]')].find(node=>node.textContent.includes('subtotal'))
        if(!row)return
        row.click()
        await Promise.resolve()
        return ['[data-before]','[data-after]','[data-inputs]'].map(s=>document.querySelector(s)?.textContent)
      })()`,
      )
      return values?.[1] === after && values
    }, 'subtotal ' + after)
    assert.equal(details[0], before)
    assert.ok(details[2].includes('items[0].quantity'))
  }
  await checkSubtotal('20', '32')
  const selection = await evaluate(
    client,
    panel.targetId,
    `(async ()=>{
      const root=document.querySelector('button[data-root-id]:not([data-root-id="0"])')
      root.click()
      await Promise.resolve()
      return [root.getAttribute('aria-label'),root.getAttribute('aria-pressed'),document.querySelector('select[aria-label="Connection"]').value]
    })()`,
  )
  assert.match(selection[0], /^Cart #\d+$/)
  assert.equal(selection[1], 'true')
  assert.equal(selection[2], selection[0].split('#')[1])
  await quantity.fill('3')
  await checkSubtotal('32', '44')
  await page.getByRole('button', { name: 'Counter', exact: true }).click()
  await waitFor(
    () =>
      evaluate(
        client,
        panel.targetId,
        `document.querySelector('button[data-root-id]:not([data-root-id="0"])')?.getAttribute('aria-label')?.startsWith('Counter #') && document.querySelectorAll('[data-event-id]').length===0`,
      ),
    'previous root cleanup',
  )
  console.log(
    'Live Chromium DevTools connections, cleanup, subtotal changes and nested inputs verified',
  )
} finally {
  await context?.close()
  await app.close()
}
