import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { build } from 'esbuild'
import { chromium, firefox, webkit } from 'playwright'

// Bundle both public imports in one module graph. No server, fake clock or rAF shim.
const { outputFiles } = await build({
  stdin: {
    resolveDir: process.cwd(),
    contents: `
      import { mount, element, signal, onCleanup, flushSync } from '@bingo/core'
      import { scheduleFrames } from '@bingo/core/frame'

      const nextFrame = () => new Promise(resolve => requestAnimationFrame(resolve))
      export async function check(mode) {
        const host = document.querySelector('main')
        const count = signal(0)
        const controller = new AbortController()
        const steps = []
        const total = 6
        let cleanups = 0
        let task
        function work(i) {
          steps.push(i)
          count.value = i + 1
        }
        const stop = mount(() => {
          onCleanup(() => cleanups++)
          if (mode !== 'sync') {
            // Use a positive budget below clock precision to force yielding without
            // depending on CPU speed or burning time in a busy loop.
            task = scheduleFrames(total, work, {
              budgetMs: Number.MIN_VALUE,
              signal: controller.signal,
            })
          }
          return element('output', null, [() => count.value + ' / ' + total])
        }, host)
        const output = host.querySelector('output')
        const initial = output.innerText
        if (mode === 'sync') {
          for (let i = 0; i < total; i++) work(i)
          flushSync()
        } else {
          await nextFrame()
        }
        const first = output.innerText
        const visible = output.getClientRects().length > 0 && output.isConnected
        if (mode === 'unmount') stop()
        if (mode === 'abort') controller.abort()
        const status = task ? await task.done : 'completed'
        await nextFrame()
        const html = host.innerHTML
        const final = output.textContent
        const reused = mode === 'unmount' || host.firstElementChild === output
        stop()
        count.value = 99
        flushSync()
        await nextFrame()
        return {
          initial, first, visible, status, steps, html, final, reused, cleanups,
          empty: host.childNodes.length === 0, detached: output.textContent,
        }
      }
    `,
  },
  bundle: true,
  format: 'iife',
  globalName: 'frameSuite',
  platform: 'browser',
  target: 'es2022',
  write: false,
})

const chrome = existsSync('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
for (const [name, engine] of [
  [chrome ? 'Chrome' : 'Chromium', chromium],
  ['Firefox', firefox],
  ['WebKit', webkit],
]) {
  const browser = await engine.launch(engine === chromium && chrome ? { channel: 'chrome' } : {})
  try {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.setContent('<!doctype html><main></main>')
    await page.addScriptTag({ content: outputFiles[0].text })
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
    let reference
    for (const mode of ['sync', 'complete', 'unmount', 'abort']) {
      const result = await page.evaluate((mode) => window.frameSuite.check(mode), mode)
      const label = name + ' ' + mode
      const cancelled = mode === 'unmount' || mode === 'abort'
      assert.equal(result.initial, '0 / 6', label)
      assert.equal(result.first, mode === 'sync' ? '6 / 6' : '1 / 6', label)
      assert.equal(result.visible, true, label)
      assert.equal(result.status, cancelled ? 'cancelled' : 'completed', label)
      assert.deepEqual(result.steps, cancelled ? [0] : [0, 1, 2, 3, 4, 5], label)
      assert.equal(result.final, cancelled ? '1 / 6' : '6 / 6', label)
      if (mode === 'sync') reference = result.html
      if (mode === 'complete') assert.equal(result.html, reference, label)
      if (mode === 'unmount') assert.equal(result.html, '', label)
      assert.equal(result.reused && result.empty, true, label)
      assert.equal(result.cleanups, 1, label)
      assert.equal(result.detached, result.final, label)
    }
    assert.deepEqual(errors, [])
    console.log(name + ' frame scheduling, progress, final DOM and cleanup OK')
  } finally {
    await browser.close()
  }
}
