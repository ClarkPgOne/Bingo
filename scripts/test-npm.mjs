import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const { version } = json('package.json')
const base = resolve('dist/npm', version)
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
  const entries = Object.keys(core.exports)
    .filter((k) => !k.endsWith('.css'))
    .map((k) => 'bingox' + k.slice(1))
  writeFileSync(
    join(scratch, 'check.mjs'),
    `
    import assert from 'node:assert/strict'
    import { signal, effect, flushSync } from 'bingox'
    import { renderToString } from 'bingox/server'
    for (const name of ${JSON.stringify(entries)}) await import(name)
    const count=signal(0)
    let seen
    const stop=effect(()=>{seen=count.value})
    count.value++
    flushSync()
    assert.equal(seen,1)
    assert.equal(renderToString(()=>String(count.value)),'1')
    stop()
  `,
  )
  run(process.execPath, ['check.mjs'])
  writeFileSync(
    join(scratch, 'check.ts'),
    "import { signal } from 'bingox'\nimport { renderToString } from 'bingox/server'\nconst s = signal(0)\nconst html: string = renderToString(() => String(s.value))\n",
  )
  run(process.execPath, [
    resolve('node_modules/typescript/bin/tsc'),
    '--module',
    'NodeNext',
    '--target',
    'ES2022',
    '--strict',
    '--noEmit',
    'check.ts',
  ])
  console.log('Offline installation, runtime exports, declarations and starter verified.')
} finally {
  rmSync(scratch, { recursive: true, force: true })
}
