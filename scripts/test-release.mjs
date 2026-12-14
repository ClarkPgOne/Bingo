import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const dir = resolve('dist/release', version)
const staging = mkdtempSync(join(tmpdir(), 'bingo-install-'))
const project = mkdtempSync(join(tmpdir(), 'bingo-user-'))
const manifest = readFileSync(join(dir, 'SHA256SUMS'), 'utf8').trim().split('\n')
const archives = new Map()
for (const line of manifest) {
  const [hash, name] = line.split('  ')
  const path = join(dir, name)
  assert.equal(createHash('sha256').update(readFileSync(path)).digest('hex'), hash, name)
  const suffix = '-' + version + '.tgz'
  assert.ok(name.endsWith(suffix))
  archives.set(name.slice(0, -suffix.length), path)
}

try {
  const install = (cwd, options) =>
    execFileSync('npm', ['install', '--no-audit', '--no-fund', '--ignore-scripts', ...options], {
      cwd,
    })
  const packages = [
    'create-bingo',
    'bingo-core',
    'bingo-router',
    'bingo-store',
    'bingo-scheduler',
    'bingo-reactivity',
    'bingo-runtime-dom',
  ]
  writeFileSync(join(staging, 'package.json'), '{"private":true,"type":"module"}')
  install(staging, ['--offline', ...packages.map((n) => archives.get(n))])
  const cli = join(staging, 'node_modules/create-bingo/index.mjs')
  const target = join(project, 'release-demo')
  // Exercise the documented npm command with the exact file path and an empty cache.
  execFileSync(
    'npm',
    [
      'exec',
      '--offline',
      '--yes',
      '--package=' + archives.get('create-bingo'),
      '--',
      'create-bingo',
      'release-demo',
    ],
    {
      cwd: project,
      env: { ...process.env, npm_config_cache: join(project, 'npm-cache') },
      stdio: 'inherit',
    },
  )
  const app = JSON.parse(readFileSync(join(target, 'package.json'), 'utf8'))
  assert.equal(app.name, 'release-demo')
  assert.equal(app.dependencies['@bingo/core'], 'file:vendor/core')
  assert.equal(spawnSync(process.execPath, [cli, target], { cwd: staging }).status, 1)
  writeFileSync(
    join(staging, 'check.mjs'),
    `
    import assert from 'node:assert/strict'
    import { signal, effect, flushSync } from '@bingo/core'
    import { renderToString } from '@bingo/core/server'
    import { formElement } from '@bingo/core/forms'
    import { reactive } from '@bingo/store'
    import { matchRoute } from '@bingo/router'
    const state = reactive({ n: 1 })
    const text = signal('')
    const stop = effect(()=> text.value=String(state.n))
    state.n++
    flushSync()
    assert.equal(renderToString(()=>text.value),'2')
    assert.equal(matchRoute({},'/ready').path,'/ready')
    assert.equal(typeof formElement,'function')
    stop()
  `,
  )
  execFileSync(process.execPath, ['check.mjs'], { cwd: staging })
  console.log('Archive digests, offline install, shared reactivity and CLI checks passed')
  if (process.argv.includes('--build-app')) {
    const { devDependencies } = JSON.parse(readFileSync('package.json', 'utf8'))
    install(staging, [
      archives.get('bingo-compiler'),
      archives.get('bingo-vite-plugin'),
      'vite@' + devDependencies.vite,
      'typescript@' + devDependencies.typescript,
    ])
    execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `
      import { compile } from '@bingo/compiler'
      import bingo from '@bingo/vite-plugin'
      if (!compile('function Test(){return <p>ok</p>}').code.includes('@bingo/core') ||
        bingo().name !== 'bingo:jsx') throw Error('Packaged build tools did not load')
    `,
      ],
      { cwd: staging, stdio: 'inherit' },
    )
    install(target, [])
    const source = join(target, 'src/main.tsx')
    const body = readFileSync(source, 'utf8')
    assert.ok(body.includes('let count = 0'))
    writeFileSync(
      source,
      body
        .replace('let count = 0', "let count = 0; let query = ''; let tags = ['A']")
        .replace(
          '<main>',
          '<main><input bind:committed={query} /><select multiple bind:values={tags}><option>A</option></select>',
        ),
    )

    execFileSync('npm', ['run', 'build'], { cwd: target, stdio: 'inherit' })
    console.log('Generated application build passed')
  }
} finally {
  rmSync(project, { recursive: true, force: true })
  rmSync(staging, { recursive: true, force: true })
}
