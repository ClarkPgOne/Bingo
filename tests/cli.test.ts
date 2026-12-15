// @vitest-environment node
import { it, expect, onTestFinished } from 'vitest'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'

function starter() {
  const parent = mkdtempSync(join(tmpdir(), 'bingo-cli-'))
  onTestFinished(() => rmSync(parent, { recursive: true, force: true }))
  const target = join(parent, 'my-demo')
  const create = () =>
    spawnSync(process.execPath, ['packages/create-bingo/index.mjs', target], { encoding: 'utf8' })
  const initial = create()
  expect(initial.status, initial.stderr).toBe(0)
  return { target, create }
}

it('builds a portable app and refuses to overwrite an existing directory', () => {
  const { target, create } = starter()
  const manifest = JSON.parse(readFileSync(join(target, 'package.json'), 'utf8'))
  expect(manifest.dependencies['@bingo/core']).toBe('file:vendor/core')
  expect(manifest.dependencies['@bingo/store']).toBe('file:vendor/store')
  expect(manifest.dependencies['@bingo/router']).toBe('file:vendor/router')
  const router = JSON.parse(readFileSync(join(target, 'vendor/router/package.json'), 'utf8'))
  const core = JSON.parse(readFileSync(join(target, 'vendor/core/package.json'), 'utf8'))
  expect(core.exports['./dense.css']).toBe('./dense.css')
  expect(core.sideEffects).toContain('./dense.css')
  expect(readFileSync(join(target, 'vendor/core/dense.css'), 'utf8')).toBe(
    readFileSync('packages/core/dense.css', 'utf8'),
  )
  expect(readFileSync(join(target, 'src/main.tsx'), 'utf8')).toContain('@bingo/core/dense.css')
  expect(core.exports['./form.css']).toBe('./form.css')
  expect(core.sideEffects).toContain('./form.css')
  expect(readFileSync(join(target, 'vendor/core/form.css'), 'utf8')).toBe(
    readFileSync('packages/core/form.css', 'utf8'),
  )
  for (const name of ['core', 'router', 'store', 'vite-plugin']) {
    const dir = join(target, 'vendor', name)
    expect(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).license).toBe('MIT')
    expect(readFileSync(join(dir, 'LICENSE'), 'utf8')).toBe(readFileSync('LICENSE', 'utf8'))
  }
  expect(router.peerDependencies['@bingo/core']).toBe(core.version)
  expect(existsSync(join(target, 'vendor/router', router.types))).toBe(true)
  expect(existsSync(join(target, 'vendor/core/core/index.d.ts'))).toBe(true)
  expect(existsSync(join(target, 'vendor/core/core/lazy.d.ts'))).toBe(true)
  expect(existsSync(join(target, 'vendor/core/core/frame.d.ts'))).toBe(true)
  for (const name of [
    'forms',
    'frame',
    'island',
    'server',
    'hydrate',
    'embed',
    'debug',
    'devtools',
  ]) {
    const entry = core.exports['./' + name]
    expect(existsSync(join(target, 'vendor/core', entry.types))).toBe(true)
    expect(existsSync(join(target, 'vendor/core', entry.import))).toBe(true)
  }
  expect(existsSync(join(target, 'vendor/vite-plugin/index.js'))).toBe(true)
  const source = join(target, 'src/main.tsx')
  const original = readFileSync(source, 'utf8')
  expect(original).toContain('count++')
  expect(create().status).not.toBe(0)
  expect(readFileSync(source, 'utf8')).toBe(original)
})

it('shares core with the router, store and frame entry and resolves their declarations', () => {
  const { target } = starter()
  // Resolve only the app's local dependencies, without a registry or the workspace aliases.
  for (const pkg of ['core', 'router', 'store']) {
    cpSync(join(target, 'vendor', pkg), join(target, 'node_modules/@bingo', pkg), {
      recursive: true,
    })
  }
  writeFileSync(
    join(target, 'demo.ts'),
    `
    import { createRoot, effect, flushSync } from '@bingo/core'
    import { formElement } from '@bingo/core/forms'
    import { renderToString, renderToStream } from '@bingo/core/server'
    import { embed } from '@bingo/core/embed'
    import { hydrate } from '@bingo/core/hydrate'
    import { connectDevtools } from '@bingo/core/devtools'
    import { trace } from '@bingo/core/debug'
    import {activateWhenVisible} from '@bingo/core/island'
    import { scheduleFrames, type FrameTask } from '@bingo/core/frame'
    import { reactive, createStore } from '@bingo/store'
    import { createRouter, type Routes } from '@bingo/router'
    Object.assign(globalThis, {
      window: new EventTarget(),
      location: new URL('https://example.test/#/'),
    })
    if (![formElement, activateWhenVisible, renderToStream, embed, hydrate, trace, connectDevtools].every(fn => typeof fn === 'function') || renderToString(()=>'<hello>') !== '&lt;hello&gt;')
      throw Error('Missing optional entries')
    const routes: Routes = {
      '/': () => 'home',
      '/item/:id': ({ params, query }) => params.id + ':' + query.get('sort'),
      '*': () => 'missing',
    }
    const pages: string[] = []
    const navigation = createRoot((dispose) => {
      const router = createRouter(routes)
      const view = router.View()
      effect(() => { pages.push(String(view())) })
      return { dispose, router }
    })
    navigation.router.navigate('/item/red%20chair?sort=price')
    flushSync()
    location.hash = '/other'
    window.dispatchEvent(new Event('hashchange'))
    flushSync()
    if (pages.join(',') !== 'home,red chair:price,missing') throw Error('Router did not update')
    navigation.dispose()
    location.hash = '/'
    window.dispatchEvent(new Event('hashchange'))
    flushSync()
    if (navigation.router.path !== '/other' || pages.length !== 3) throw Error('Router listener leaked')

    const profile = reactive({ user: { name: 'A' } })
    const count = createStore({ n: 0 })
    const values: string[] = []
    const stop = effect(() => { values.push(profile.user.name + count.state.n) })
    profile.user.name = 'B'
    flushSync()
    count.patch({ n: 1 })
    flushSync()
    const callbacks = new Map<number, FrameRequestCallback>()
    globalThis.requestAnimationFrame = (fn) => { callbacks.set(0, fn); return 0 }
    globalThis.cancelAnimationFrame = (id) => { callbacks.delete(id) }
    const task: FrameTask = scheduleFrames(1, () => { count.patch({ n: 2 }) })
    callbacks.get(0)!(performance.now())
    if (values.at(-1) !== 'B2') throw Error('Separate flush queues')
    if (await task.done !== 'completed') throw Error('Frame did not complete')
    const { dispose, child } = createRoot((dispose) => ({
      dispose,
      child: scheduleFrames(1, () => { throw Error('Orphan frame') }),
    }))
    dispose()
    if (callbacks.size || await child.done !== 'cancelled') throw Error('Separate owner scopes')
    stop()
    console.log(values.join(','))
  `,
  )
  const run = (...args: string[]) =>
    spawnSync(process.execPath, args, { cwd: target, encoding: 'utf8' })
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc')
  const built = run(tsc, '--strict', '--target', 'ES2022', '--module', 'NodeNext', 'demo.ts')
  expect(built.status, built.stdout + built.stderr).toBe(0)
  const result = run('demo.js')
  expect(result.status, result.stderr).toBe(0)
  expect(result.stdout.trim()).toBe('A0,B0,B1,B2')
})
