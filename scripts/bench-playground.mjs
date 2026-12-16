import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { chromium, firefox, webkit } from 'playwright'
import { preview } from 'vite'
import { openAdmin } from './check-admin.mjs'
import { openCart } from './check-cart.mjs'

const engines = { chromium, firefox, webkit }
const option = process.argv.slice(2).find((arg) => arg.startsWith('--browser='))
const names = option ? option.slice(10).split(',') : Object.keys(engines)
const results = {
  warmups: 8,
  rounds: 40,
  measures: {
    commitMs: 'Synthetic input dispatch through the reactive microtask and forced layout',
    frameMs: 'Synthetic input dispatch to the next animation frame callback, including layout',
  },
  browsers: {},
}

// The interaction loop stays in the page so Playwright transport is outside both timers.
async function measure(input, { scenario, warmups, rounds }) {
  const frame = () => new Promise((resolve) => requestAnimationFrame(resolve))
  const cases = {
    cart: ['2', '1'],
    inventory: ['nb-01', ''],
    grid: ['17.5', '3'],
  }
  const text = (s) => document.querySelector(s).textContent.trim()
  const count = (s) => document.querySelectorAll(s).length
  const units = () => Number(text('[data-units]').replaceAll(',', ''))
  const otherUnits = scenario === 'grid' ? units() - Number(input.value) : 0
  const correct = (first) => {
    if (scenario === 'cart')
      return (
        text('.cart-summary strong') === (first ? 'Total $32' : 'Total $23') &&
        text('.cart-summary small') ===
          (first ? 'Shipping $0 · Free from $30' : 'Shipping $3 · Free from $30')
      )
    if (scenario === 'inventory')
      return (
        count('.pt-product') === (first ? 1 : 6) &&
        !!document.querySelector('[aria-label="Edit Grid notebook"]')
      )
    return (
      count('form input') === 1000 &&
      text('#status-A-001') === (first ? 'Invalid' : 'Low') &&
      text('[data-count="invalid"]') === (first ? '1' : '0') &&
      units() === otherUnits + (first ? 0 : 3)
    )
  }

  await document.fonts.ready
  input.focus()
  const samples = []
  for (let i = 0; i < warmups + rounds; i++) {
    // Begin each edit at a frame boundary, outside the preceding assertions.
    await frame()
    const value = cases[scenario][i % 2]
    if (document.hidden || input.value === value) throw Error('Inactive trial: ' + scenario)
    input.value = value
    const event = new Event('input', { bubbles: true })
    const start = performance.now()
    input.dispatchEvent(event)
    // The reactive queue drains in a microtask. Include a synchronous layout read.
    await Promise.resolve()
    void document.body.offsetHeight
    const commitMs = performance.now() - start
    await frame()
    const frameMs = performance.now() - start
    if (
      document.hidden ||
      document.activeElement !== input ||
      input.value !== value ||
      !correct(i % 2 === 0)
    )
      throw Error('Unexpected result in ' + scenario + ' on edit ' + i)
    if (i >= warmups) samples.push({ commitMs, frameMs })
  }
  return samples
}

async function check(page, origin, scenario) {
  let input
  if (scenario === 'cart') {
    input = await openCart(page, origin)
  } else if (scenario === 'inventory') {
    const admin = await openAdmin(page, origin)
    await admin
      .getByRole('navigation', { name: 'Store sections' })
      .getByRole('link', { name: 'Inventory' })
      .click()
    input = admin.getByLabel('Search inventory')
  } else {
    await page.goto(origin + '/grid.html')
    input = page.getByRole('textbox', { name: 'Bin A-001 quantity', exact: true })
  }
  await page.bringToFront()
  const { rounds, warmups } = results
  const samples = await input.evaluate(measure, { scenario, rounds, warmups })
  assert.equal(samples.length, rounds)
  assert.ok(
    samples.every(({ commitMs, frameMs }) => commitMs >= 0 && frameMs > 0 && commitMs <= frameMs),
  )
  const frames = samples.map((s) => s.frameMs).sort((a, b) => a - b)
  return {
    commitMeanMs: samples.reduce((n, s) => n + s.commitMs, 0) / rounds,
    frameMedianMs: (frames[rounds / 2 - 1] + frames[rounds / 2]) / 2,
    frameP95Ms: frames[Math.ceil(rounds * 0.95) - 1],
    samples,
  }
}

const server = await preview({
  root: 'examples/playground',
  preview: { host: '127.0.0.1', port: 0, open: false },
})
try {
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  for (const name of names) {
    if (!Object.hasOwn(engines, name)) throw Error('Unknown Playwright engine: ' + name)
    const engine = engines[name]
    const chrome =
      engine === chromium &&
      existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
    const browser = await engine.launch(chrome ? { channel: 'chrome' } : {})
    try {
      const page = await browser.newPage({
        viewport: { width: 1440, height: 940 },
        locale: 'en-US',
      })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      const cases = {}
      for (const scenario of ['cart', 'inventory', 'grid']) {
        const result = await check(page, origin, scenario)
        assert.deepEqual(errors, [])
        cases[scenario] = result
        console.log(
          name,
          scenario,
          'mean commit',
          result.commitMeanMs.toFixed(3),
          'ms, next frame P50 / P95',
          result.frameMedianMs.toFixed(2),
          '/',
          result.frameP95Ms.toFixed(2),
          'ms',
        )
      }
      results.browsers[name] = { name: chrome ? 'chrome' : name, version: browser.version(), cases }
    } finally {
      await browser.close()
    }
  }
} finally {
  await server.close()
}
await mkdir('test-results', { recursive: true })
await writeFile(
  'test-results/playground-interactions.json',
  JSON.stringify(results, null, 2) + '\n',
)
