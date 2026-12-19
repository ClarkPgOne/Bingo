// @vitest-environment node
import { afterAll, beforeAll, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  symlinkSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const temp = mkdtempSync(join(tmpdir(), 'bingox-upgrade-cli-'))
const starter = join(temp, 'starter')
const cli = resolve('packages/create-bingox/index.mjs')
const run = (...args: string[]) => spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' })
const read = (file: string) => JSON.parse(readFileSync(file, 'utf8'))

beforeAll(() => {
  const result = run(starter)
  expect(result.status, result.stderr).toBe(0)
})
afterAll(() => rmSync(temp, { recursive: true, force: true }))

function project() {
  const root = mkdtempSync(join(temp, 'app-'))
  cpSync(starter, root, { recursive: true })
  writeFileSync(join(root, 'vite.config.ts'), '// Configuration specific to this application.\n')
  writeFileSync(join(root, 'src/main.tsx'), '// Local project edits.\n')
  return root
}

function inventory(root: string) {
  return Object.fromEntries(
    readdirSync(root, { recursive: true, withFileTypes: true }).map((entry) => {
      const path = join(entry.parentPath, entry.name)
      return [
        path.slice(root.length),
        entry.isFile() ? createHash('sha256').update(readFileSync(path)).digest('hex') : null,
      ]
    }),
  )
}

function command(project: string, action: string, ...flags: string[]) {
  const result = run(action, project, '--json', ...flags)
  expect(result.stdout, result.stderr).toContain('"issues"')
  const report = JSON.parse(result.stdout)
  expect(result.status).toBe(report.issues.length ? 1 : 0)
  return report
}

it('inspects an uninstalled application, previews by default and skips a matching version', () => {
  const root = project()
  const original = inventory(root)
  for (const [cmd, ...args] of [['doctor'], ['upgrade'], ['upgrade', '--apply']]) {
    expect(command(root, cmd!, ...args)).toMatchObject({
      mode: 'not installed',
      changes: [],
      issues: [],
      applied: false,
    })
    expect(inventory(root)).toEqual(original)
  }
})

it('refuses local vendor edits, mixed versions and non-vendor dependencies', () => {
  const root = project()
  const vendor = join(root, 'vendor/router/package.json')
  writeFileSync(vendor, JSON.stringify({ ...read(vendor), version: '0.0.1' }))
  writeFileSync(join(root, 'vendor/core/local.js'), 'export default 42')
  const pkg = join(root, 'package.json')
  const app = read(pkg)
  app.dependencies.bingox = 'latest'
  writeFileSync(pkg, JSON.stringify(app))
  const original = inventory(root)
  const report = command(root, 'upgrade', '--apply')
  expect(report.applied).toBe(false)
  expect(report.issues.join('\n')).toMatch(/Local edits .*vendor\/core/)
  expect(report.issues.join('\n')).toContain('Mixed BingoX vendor versions')
  expect(report.issues.join('\n')).toContain('Expected bingox to use file:vendor/core')
  expect(inventory(root)).toEqual(original)
})

it('rejects runtime aliases, other lockfiles and conflicting arguments before modifying the app', () => {
  const root = project()
  const file = join(root, 'package.json')
  const manifest = read(file)
  manifest.dependencies.alias = 'npm:bingox@1.2.0'
  writeFileSync(file, JSON.stringify(manifest))
  writeFileSync(join(root, 'pnpm-lock.yaml'), '')
  const original = inventory(root)
  const report = command(root, 'upgrade', '--apply')
  expect(report.issues).toContain('Duplicate BingoX runtime in dependencies as alias')
  expect(report.issues).toContain('Unsupported package manager lockfile pnpm-lock.yaml')
  for (const flags of [
    ['--apply', '--dry-run'],
    ['--apply', '--force'],
  ]) {
    const invalid = command(root, 'upgrade', ...flags)
    expect(invalid.applied).toBe(false)
    expect(invalid.issues).toHaveLength(1)
  }
  expect(inventory(root)).toEqual(original)
})

it('refuses local path aliases and optional overrides before npm generates a lock', () => {
  const root = project()
  const file = join(root, 'package.json')
  const app = read(file)
  app.dependencies.extra = './vendor/core'
  app.devDependencies.extraPlugin = 'file:./vendor/router/../vite-plugin/'
  app.optionalDependencies = { '@bingox/store': '^1.2.0', another: 'npm:@bingox/router@1.2.0' }
  writeFileSync(file, JSON.stringify(app))
  const original = inventory(root)
  for (const [action, ...flags] of [['doctor'], ['upgrade', '--apply']]) {
    const report = command(root, action!, ...flags)
    expect(report.issues).toEqual(
      expect.arrayContaining([
        'Duplicate BingoX runtime in dependencies as extra',
        'Duplicate @bingox/vite-plugin in devDependencies as extraPlugin',
        'Duplicate @bingox/store in optionalDependencies as @bingox/store',
        'Duplicate @bingox/router in optionalDependencies as another',
      ]),
    )
    expect(report.applied).toBe(false)
    expect(inventory(root)).toEqual(original)
  }
})

it('reports stale package pins and duplicate runtimes on disk and in the npm lock', () => {
  const root = project()
  const duplicate = join(root, 'node_modules', 'some-dep', 'node_modules', 'bingox')
  mkdirSync(duplicate, { recursive: true })
  const lock = join(root, 'package-lock.json')
  const packages = {
    '': read(join(root, 'package.json')),
    'node_modules/bingox': { version: '1.0.0', resolved: 'file:vendor/core' },
    'node_modules/extra/node_modules/bingox': { version: '1.1.0' },
    'node_modules/alias': { link: true, resolved: 'vendor/core' },
  }
  writeFileSync(lock, JSON.stringify({ lockfileVersion: 3, packages }))
  const original = inventory(root)
  const report = command(root, 'upgrade', '--dry-run')
  expect(report.issues).toContain('Stale bingox in package-lock.json')
  expect(report.issues).toContain(
    'Duplicate BingoX runtime at node_modules/alias in package-lock.json',
  )
  expect(report.issues).toContain(
    'Duplicate BingoX runtime at node_modules/some-dep/node_modules/bingox',
  )
  expect(report.issues.join('\n')).toContain(
    'Duplicate BingoX runtime at node_modules/extra/node_modules/bingox',
  )
  expect(inventory(root)).toEqual(original)
})

it('never follows a directory link inside a managed vendor package or replaces an unfinished upgrade', () => {
  const root = project()
  symlinkSync(
    starter,
    join(root, 'vendor/core/extra'),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
  mkdirSync(join(root, '.bingox-upgrade'))
  const report = command(root, 'upgrade', '--apply')
  expect(report.applied).toBe(false)
  expect(report.issues.join('\n')).toContain('regular file or directory')
  expect(report.issues.join('\n')).toContain('unfinished upgrade')
  expect(existsSync(join(root, '.bingox-upgrade'))).toBe(true)
})

it('restores replaced directories and the exact original lock after a late verification error', async () => {
  const root = project()
  const lock = join(root, 'package-lock.json')
  const raw = '{"lockfileVersion":3}\n'
  writeFileSync(lock, raw)
  // The transaction uses file hashes and sorted [path, digest] directory records.
  const digest = (bytes: string) => createHash('sha256').update(bytes).digest('hex')
  const folderHash = (file: string) => digest(JSON.stringify(['example', digest(file)]))
  const changes = ['a', 'b'].map((name) => {
    const source = join(temp, 'replacement-' + name)
    mkdirSync(source)
    writeFileSync(join(source, 'example'), 'new')
    mkdirSync(join(root, name))
    writeFileSync(join(root, name, 'example'), 'old')
    return { path: name, source, original: folderHash('old'), replacement: folderHash('new') }
  })
  const original = inventory(root)
  const { replacePackages } = await import(
    pathToFileURL(resolve('packages/create-bingox/upgrade.mjs')).href
  )
  const commit = () =>
    replacePackages(
      root,
      [...changes, { path: 'package-lock.json', content: '{}', original: digest(raw) }],
      () => {
        expect(readFileSync(join(root, 'a/example'), 'utf8')).toBe('new')
        expect(readFileSync(lock, 'utf8')).toBe('{}')
        throw Error('Simulated verification error')
      },
    )
  expect(commit).toThrow('Simulated verification error')
  expect(inventory(root)).toEqual(original)
  expect(existsSync(join(root, '.bingox-upgrade'))).toBe(false)
})
