// Run "npm run build:lib && node scripts/bench-templates.mjs" from the project root.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { chromium, firefox, webkit } from 'playwright'
import { compile } from '@bingox/compiler'
import { legacyImports } from './bench-imports.mjs'
import { compile as baseline } from '../benchmarks/browsers/baseline-compiler.js'
import { median } from './bench-browser.mjs'

const root = resolve(import.meta.dirname, '..')
const count = 1000
const rounds = 11
const warmups = 3
const viewport = { width: 1280, height: 800 }
const source = `
  import { mount, signal, flushSync } from 'bingox'
  export { flushSync }

  function Category() {
    return <span class="category">Office supplies</span>
  }
  function Location() {
    return <small>Warehouse A</small>
  }
  function Warehouse() {
    return <footer><Location /></footer>
  }
  function InventoryCard(props) {
    const { title, stock } = props.item
    return (
      <article class="product">
        <header>
          <Category />
          <h3>{title.value}</h3>
        </header>
        <div class="availability">
          <span>Available</span>
          <strong>{stock.value}</strong>
          <span>units</span>
        </div>
        <Warehouse />
      </article>
    )
  }

  export function render(host, count) {
    const items = Array.from({ length: count }, (_, i) => ({
      title: signal('Notebook ' + i),
      stock: signal(i + 1),
    }))
    const dispose = mount(
      () => <section>{items.map(item => <InventoryCard item={item} />)}</section>,
      host,
    )
    return { items, dispose }
  }
`

async function bundle(frozen) {
  const filename = 'inventory.jsx'
  const transform = frozen ? baseline : compile
  const { code } = transform(frozen ? legacyImports(source) : source, { filename })
  const result = await build({
    stdin: { contents: code, resolveDir: root, sourcefile: filename },
    alias: frozen
      ? { '@bingo/core': resolve(root, 'benchmarks/browsers/baseline-runtime.js') }
      : {},
    bundle: true,
    write: false,
    minify: true,
    platform: 'browser',
    format: 'iife',
    globalName: 'cards',
    target: 'es2022',
    conditions: ['browser', 'production'],
    define: { 'process.env.NODE_ENV': '"production"' },
  })
  return result.outputFiles[0].text
}

// Run in a separate document. Instrumentation never runs in a timed realm.
function verify(count) {
  const assert = (ok, message) => {
    if (!ok) throw Error(message)
  }
  const host = document.getElementById('app')
  const original = Node.prototype.cloneNode
  let cardClones = 0
  Node.prototype.cloneNode = function (deep) {
    if (deep && this.nodeName === 'ARTICLE') cardClones++
    return original.call(this, deep)
  }
  let mounted
  try {
    mounted = cards.render(host, count)
  } finally {
    Node.prototype.cloneNode = original
  }
  const { items, dispose } = mounted
  const grid = host.firstElementChild
  const rows = [...grid.children]
  assert(rows.length === count, 'Wrong card count')
  const slots = rows.map((row, i) => {
    const title = row.querySelector('header > h3')
    const stock = row.querySelector('.availability > strong')
    assert(row.matches('article.product') && row.childElementCount === 3, 'Wrong card structure')
    assert(
      row.querySelector('header > .category').textContent === 'Office supplies',
      'Wrong category',
    )
    assert(
      stock.previousElementSibling.textContent === 'Available' &&
        stock.nextElementSibling.textContent === 'units',
      'Wrong stock labels',
    )
    assert(row.querySelector('footer > small').textContent === 'Warehouse A', 'Wrong warehouse')
    assert(
      title.textContent === 'Notebook ' + i && stock.textContent === String(i + 1),
      'Wrong initial data at ' + i,
    )
    return { title: title.firstChild, stock: stock.firstChild }
  })
  const observer = new MutationObserver(() => {})
  observer.observe(grid, { subtree: true, childList: true, characterData: true, attributes: true })
  for (const index of [0, Math.floor(count / 2), count - 1]) {
    for (const key of ['title', 'stock']) {
      const node = slots[index][key]
      const value = key === 'title' ? 'Refill ' + index : count + index
      items[index][key].value = value
      cards.flushSync()
      const changes = observer.takeRecords()
      assert(
        changes.length === 1 && changes[0].target === node && node.data === String(value),
        'Expected a single text update at ' + index + '.' + key,
      )
    }
  }
  // Exercise both a queued write at disposal and new writes to every retained signal.
  items[0].title.value = 'Pending'
  dispose()
  assert(!host.hasChildNodes() && !grid.isConnected, 'Unmount left cards attached')
  cards.flushSync()
  for (const item of items) {
    item.title.value = 'Detached'
    item.stock.value = -1
  }
  cards.flushSync()
  assert(observer.takeRecords().length === 0, 'Detached cards still receive updates')
  observer.disconnect()
  return { cardClones, isolatedUpdates: 6, detachedWrites: count * 2 }
}

// Each navigation starts with an empty template cache. The timed interval includes
// data and signal setup plus DOM commit. Layout, checks and unmount are outside it.
function measure({ count, warmups }) {
  const host = document.getElementById('app')
  function sample() {
    void host.offsetHeight
    const start = performance.now()
    const { dispose } = cards.render(host, count)
    const elapsed = performance.now() - start
    if (host.firstElementChild?.childElementCount !== count) throw Error('Incomplete mount')
    void host.offsetHeight
    dispose()
    if (host.hasChildNodes()) throw Error('Incomplete cleanup')
    return elapsed
  }
  const cold = sample()
  for (let n = 0; n < warmups; n++) sample()
  return { cold, hot: sample() }
}

const bundles = { before: await bundle(true), bingo: await bundle(false) }
const sha = (text) => createHash('sha256').update(text).digest('hex')
const results = {
  meta: {
    date: new Date().toISOString(),
    cpu: cpus()[0].model,
    platform: process.platform,
    arch: process.arch,
    baseline: '632a4f8',
    count,
    slotsPerCard: 2,
    rounds,
    warmups,
    viewport,
    timings:
      'Median DOM mount time in ms. Each fresh document contributes one cold and one hot sample after additional warmups.',
    improvement: '100 * (before - bingo) / before. Positive means faster.',
    sha256: { source: sha(source), before: sha(bundles.before), bingo: sha(bundles.bingo) },
  },
  browsers: {},
}

async function benchmark(browser) {
  const page = await browser.newPage({ viewport })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route('**/*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      headers: {
        'Cache-Control': 'no-store',
        'Cross-Origin-Opener-Policy': 'same-origin',
        'Cross-Origin-Embedder-Policy': 'require-corp',
      },
      body: '<!doctype html><meta charset="utf-8"><style>*{margin:0;padding:0}body{font:14px/18px Arial}</style><main id="app"></main>',
    }),
  )
  let nav = 0
  async function load(id) {
    await page.goto('http://127.0.0.1/cards?document=' + ++nav, { waitUntil: 'domcontentloaded' })
    await page.addScriptTag({ content: bundles[id] })
    if (errors.length) throw Error(errors.join('\n'))
  }
  const checks = {}
  const samples = { before: [], bingo: [] }
  for (const id of ['before', 'bingo']) {
    await load(id)
    checks[id] = await page.evaluate(verify, count)
  }
  if (checks.before.cardClones !== count || checks.bingo.cardClones !== count) {
    throw Error('Both builds should clone each card shell. Rebuild with npm run build:lib.')
  }
  for (let n = 0; n < rounds; n++) {
    for (const id of n % 2 ? ['bingo', 'before'] : ['before', 'bingo']) {
      await load(id)
      samples[id].push(await page.evaluate(measure, { count, warmups }))
    }
  }
  if (errors.length) throw Error(errors.join('\n'))
  const summary = {}
  for (const metric of ['cold', 'hot']) {
    const before = median(samples.before.map((s) => s[metric]))
    const bingo = median(samples.bingo.map((s) => s[metric]))
    summary[metric] = {
      before,
      bingo,
      improvementPct: before > 0 ? (100 * (before - bingo)) / before : null,
    }
  }
  return { checks, summary, samples }
}

const chrome = existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
for (const [key, launcher] of Object.entries({ chrome: chromium, firefox, webkit })) {
  const browser = await launcher.launch(key === 'chrome' && chrome ? { channel: 'chrome' } : {})
  try {
    const result = await benchmark(browser)
    const name =
      key === 'chrome' ? (chrome ? 'Chrome' : 'Chromium') : key === 'firefox' ? 'Firefox' : 'WebKit'
    results.browsers[key] = { name, version: browser.version(), ...result }
    console.log(name, browser.version(), '| 1,000 cards, median mount time (ms)')
    console.table(result.summary)
  } finally {
    await browser.close()
  }
}
const output = resolve(root, 'benchmarks/results/templates.json')
mkdirSync(resolve(root, 'benchmarks/results'), { recursive: true })
writeFileSync(output, JSON.stringify(results, null, 2) + '\n')
console.log('Wrote', output)
