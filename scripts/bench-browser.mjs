import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'esbuild'
import { transformSync } from '@babel/core'
import solid from 'babel-preset-solid'
import { compile as vue } from '@vue/compiler-dom'
import { compile as bingo } from '@bingox/compiler'
import { legacyImports } from './bench-imports.mjs'

// The checkout and temporary snapshot directory must not become draft IDs.
export function fixtureName(path) {
  const normalized = path.replaceAll('\\', '/')
  const index = normalized.lastIndexOf('/benchmarks/')
  return index < 0 ? normalized : normalized.slice(index + 1)
}

export function createBundler(base, drivers, frozen, options = {}) {
  const file = (name) => resolve(base, name)
  const read = (name) => readFileSync(name, 'utf8')
  async function bundle(id) {
    const old = id === 'before' && !!frozen
    const snapshot = id === 'before' && options.snapshot
    const result = await build({
      entryPoints: [options.entry || file('harness.js')],
      bundle: true,
      write: false,
      platform: 'browser',
      format: 'iife',
      globalName: 'suite',
      jsx: 'automatic',
      minify: true,
      target: 'es2022',
      conditions: ['browser', 'production'],
      define: {
        __BINGO_BEFORE__: String(old),
        __BINGO_RECORD__: String(id === 'record'),
        'process.env.NODE_ENV': '"production"',
        __VUE_OPTIONS_API__: 'true',
        __VUE_PROD_DEVTOOLS__: 'false',
        __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
      },
      plugins: [
        {
          name: 'adapters',
          setup(build) {
            if (snapshot) {
              build.onResolve({ filter: /^(bingox|@bingox\/store|@bingo\/(core|store))$/ }, () => ({
                path: snapshot.runtime,
              }))
            }
            if (old) {
              build.onResolve({ filter: /^@bingo\/core$/ }, () => ({
                path: file('before-core.js'),
              }))
              build.onResolve({ filter: /^@bingo\/store$/ }, () => ({
                path: 'store',
                namespace: 'frozen',
              }))
              build.onLoad({ filter: /.*/, namespace: 'frozen' }, () => ({
                contents:
                  'export const mutable=reactive; export function reactive(){throw Error("Store unavailable in frozen build")}',
              }))
            }
            build.onResolve({ filter: /^virtual:driver$/ }, () => ({ path: file(drivers[id]) }))
            build.onResolve({ filter: /^virtual:vue-render$/ }, () => ({ path: file('vue.html') }))
            build.onLoad({ filter: /vue\.html$/ }, ({ path }) => ({
              contents: vue(read(path).trim(), {
                mode: 'module',
                hoistStatic: true,
                prefixIdentifiers: true,
              }).code,
            }))
            build.onLoad({ filter: /solid\.jsx$/ }, ({ path }) => ({
              contents: transformSync(read(path), {
                filename: path,
                configFile: false,
                babelrc: false,
                presets: [[solid, { generate: 'dom' }]],
              }).code,
            }))
            build.onLoad({ filter: /bingo\.jsx$/ }, ({ path }) => {
              const compile = snapshot ? snapshot.compile : old ? frozen : bingo
              const source = read(path)
              const input = snapshot || old ? legacyImports(source) : source
              return { contents: compile(input, { filename: fixtureName(path) }).code }
            })
          },
        },
      ],
    })
    return result.outputFiles[0].text
  }

  return bundle
}

export function createSuite(base, drivers, frozen) {
  const bundle = createBundler(base, drivers, frozen)
  const html =
    '<!doctype html><meta charset="utf-8"><style>*{padding:0;margin:0}ul{list-style:none}li{font:14px/20px Arial;height:20px;white-space:nowrap}</style><div id="app"></div>'
  async function isolate(browser, id) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } })
    const warnings = []
    page.on('pageerror', (err) => warnings.push(err.message))
    page.on('console', (m) => {
      if (m.type() === 'error') warnings.push(m.text())
    })
    // Locally fulfilled, isolated origin provides a high-resolution monotonic clock. No network I/O.
    await page.route('**/*', (r) =>
      r.fulfill({
        status: 200,
        contentType: 'text/html',
        headers: {
          'Cross-Origin-Opener-Policy': 'same-origin',
          'Cross-Origin-Embedder-Policy': 'require-corp',
        },
        body: html,
      }),
    )
    await page.goto('http://127.0.0.1/bingo-bench')
    await page.addScriptTag({ content: await bundle(id) })
    if (!(await page.evaluate(() => crossOriginIsolated)))
      throw Error('Need a cross-origin isolated page')
    const cdp = await page.context().newCDPSession(page)
    async function run(expression) {
      const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
        expression,
        returnByValue: true,
        awaitPromise: true,
      })
      if (exceptionDetails)
        throw Error(id + ' ' + (exceptionDetails.exception?.description || exceptionDetails.text))
      if (warnings.length) throw Error(id + ' ' + warnings.join(', '))
      return result.value
    }
    async function heap() {
      await cdp.send('HeapProfiler.collectGarbage')
      const { usedSize, embedderHeapUsedSize } = await cdp.send('Runtime.getHeapUsage')
      const { nodes, jsEventListeners } = await cdp.send('Memory.getDOMCounters')
      return { js: usedSize, embedder: embedderHeapUsedSize, nodes, listeners: jsEventListeners }
    }
    return { page, run, heap }
  }

  return isolate
}
export const median = (values) => {
  const sorted = values.slice().sort((a, b) => a - b)
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2
}
