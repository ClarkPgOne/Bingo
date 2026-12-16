import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const { version } = json('package.json')
const base = resolve('dist/development/npm', version)
const scratch = mkdtempSync(join(tmpdir(), 'bingox-npm-'))
const archive = (name) => join(base, name + '-' + version + '.tgz')
const run = (cmd, args) =>
  execFileSync(cmd, args, {
    cwd: scratch,
    env: { ...process.env, npm_config_cache: join(scratch, 'cache') },
    stdio: 'inherit',
  })

try {
  const names = ['bingox', 'create-bingox']
  const files = names.map(archive)
  const hashes = readFileSync(join(base, 'SHA256SUMS'), 'utf8').trim().split('\n')
  assert.deepEqual(
    hashes,
    files.map(
      (file, i) =>
        createHash('sha256').update(readFileSync(file)).digest('hex') +
        '  ' +
        names[i] +
        '-' +
        version +
        '.tgz',
    ),
  )
  writeFileSync(join(scratch, 'package.json'), '{"private":true,"type":"module"}')
  // A fresh, offline cache catches accidentally externalized workspace dependencies.
  run('npm', ['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', ...files])
  for (const name of names) {
    const pkg = json(join(scratch, 'node_modules', name, 'package.json'))
    assert.equal(pkg.name, name)
    assert.equal(pkg.version, version)
    assert.equal(pkg.private, undefined)
    assert.equal(pkg.publishConfig.access, 'public')
    assert.equal(pkg.publishConfig.registry, 'https://registry.npmjs.org/')
  }
  run('npm', ['exec', '--offline', '--', 'create-bingox', 'sample'])
  const starter = json(join(scratch, 'sample/package.json'))
  assert.equal(starter.dependencies.bingox, 'file:vendor/core')
  const source = readFileSync(join(scratch, 'sample/src/main.tsx'), 'utf8')
  assert.ok(source.includes("from 'bingox'"))
  const core = json(join(scratch, 'node_modules/bingox/package.json'))
  const bundled = json(join(scratch, 'sample/vendor/core/package.json'))
  assert.equal(bundled.version, version)
  assert.equal(core.previewVersion, undefined)
  assert.equal(bundled.previewVersion, undefined)
  assert.deepEqual(bundled.exports, core.exports)
  const entries = Object.keys(core.exports)
    .filter((k) => !k.endsWith('.css'))
    .map((k) => 'bingox' + k.slice(1))
  writeFileSync(
    join(scratch, 'check.mjs'),
    `
    import assert from 'node:assert/strict'
    import { createRoot, signal, effect, flushSync } from 'bingox'
    import { createContext, inject, provide, traceContext } from 'bingox/components'
    import { ErrorBoundary } from 'bingox/errors'
    assert.equal(typeof ErrorBoundary, 'function')
    assert.equal(typeof traceContext, 'function')
    import { renderToString } from 'bingox/server'
    for (const name of ${JSON.stringify(entries)}) await import(name)
    for(const key of ['async','memory','compute']) {
      await assert.rejects(import('bingox/' + key), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' })
    }
    const count = signal(0)
    const counter = createContext(signal(-1))
    const mode = createContext('light')
    assert.equal(mode.use(), 'light')
    assert.throws(() => mode.useSetter(), /read-only/)
    const profile = createContext({ user: { name: 'Guest' } })
    assert.throws(() => { profile.use().user.name = 'edited' }, /read-only/)
    let seen
    const dispose = createRoot((dispose) => {
      mode.provide('dark', value => { seen = value })
      assert.equal(mode.use(), 'dark')
      mode.useSetter()('requested')
      assert.equal(seen, 'requested')
      provide(counter, count)
      const shared = inject(counter)
      effect(() => { seen = shared.value })
      return dispose
    })
    count.value++
    flushSync()
    assert.equal(seen, 1)
    assert.equal(renderToString(() => String(count.value)), '1')
    dispose()
    count.value++
    flushSync()
    assert.equal(seen, 1)
    createRoot((dispose) => {
      assert.equal(inject(counter).value, -1)
      assert.equal(mode.use(), 'light')
      dispose()
    })
  `,
  )
  run(process.execPath, ['check.mjs'])
  writeFileSync(
    join(scratch, 'check.tsx'),
    `
    import { createRoot, signal } from 'bingox'
    import { createContext, inject, provide, traceContext } from 'bingox/components'
    import { ErrorBoundary } from 'bingox/errors'
    // @ts-expect-error Only preview builds can name remembered signal fields.
    signal(1, 'field')
    // @ts-expect-error The stable form entry does not include codecs or query state.
    import { defineBinding, queryParam } from 'bingox/forms'
    // @ts-expect-error Preview state must not resolve in the stable package.
    import { remember } from 'bingox/memory'
    const stopTrace: () => void = traceContext(event => String(event.kind))
    const editor = <ErrorBoundary fallback={(_, retry)=><button onClick={retry}>Retry</button>}><span>Loaded</span></ErrorBoundary>
    import { renderToString } from 'bingox/server'
    const s = signal(0)
    const counter = createContext(s)
    const account = createContext({ name: 'Guest', tags: ['new'] })
    const profile = account.use()
    const label: string = profile.name
    // @ts-expect-error Nested arrays returned from use are read-only.
    profile.tags.push('admin')
    const theme = createContext('light')
    theme.provide('dark', value => value.toUpperCase())
    theme.useSetter()('light')
    // @ts-expect-error The writer must match the token type.
    theme.useSetter()(123)
    // @ts-expect-error The provider must match the token type.
    theme.provide(true)
    const optional: number | undefined = createContext<number>().use()
    createRoot((dispose) => {
      provide(counter, s)
      const value: number = inject(counter).value
      const html: string = renderToString(() => String(value))
      dispose()
    })
    declare function Field(props: { value: number, onUpdateValue: (next: number) => void }): JSX.Element
    const field = <Field bind:value={s.value} />
    // @ts-expect-error A string cannot drive the number model.
    const invalid = <Field bind:value="string" />
    `,
  )
  run(process.execPath, [
    resolve('node_modules/typescript/bin/tsc'),
    '--module',
    'NodeNext',
    '--target',
    'ES2022',
    '--strict',
    '--noEmit',
    '--jsx',
    'preserve',
    'check.tsx',
  ])
  console.log('Offline installation, runtime exports, declarations and starter verified.')
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
