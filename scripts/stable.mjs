import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import {
  cpSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, resolve } from 'node:path'

// The private workspace includes experiments. Only this profile can feed an archive.
// Compile the selected TypeScript again so JS and declarations cannot disagree.
const previews = new Set(['async', 'memory', 'compute'])
const stable = [
  '.',
  './form.css',
  './dense.css',
  './components',
  './errors',
  './forms',
  './frame',
  './server',
  './island',
  './hydrate',
  './embed',
  './devtools',
  './debug',
]
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))

// Mark complete optional sections in shared sources. Reject malformed boundaries
// instead of accepting a partial build. No rewriting of generated JS or .d.ts.
export function stableSource(source, file) {
  let preview = false
  const lines = []
  for (const line of source.split('\n')) {
    const token = line.trim()
    if (token.includes('// @preview-')) {
      assert.equal(token, preview ? '// @preview-end' : '// @preview-start', file)
      preview = !preview
    } else if (!preview) lines.push(line)
  }
  assert.ok(!preview, 'Unclosed preview in ' + file)
  return lines.join('\n')
}

export function buildStable(root) {
  const { version } = json('package.json')
  const packages = join(root, 'packages')
  for (const file of [
    'package.json',
    'LICENSE',
    'tsconfig.json',
    'tsconfig.base.json',
    'packages',
  ]) {
    cpSync(file, join(root, file), {
      recursive: true,
      filter: (path) =>
        !path.split(/[\\/]/).some((p) => ['node_modules', 'dist', '.git'].includes(p)),
    })
  }
  const modules = join(root, 'node_modules')
  mkdirSync(join(modules, '@bingox'), { recursive: true })
  // Resolve the compiler and runtime from this clean project, never a workspace dist.
  for (const external of ['@types', 'esbuild', 'vite', 'typescript']) {
    symlinkSync(resolve('node_modules', external), join(modules, external), 'dir')
  }
  for (const external of ['@babel', '@types']) {
    const dir = join(packages, 'compiler/node_modules', external)
    mkdirSync(dirname(dir), { recursive: true })
    symlinkSync(resolve('packages/compiler/node_modules', external), dir, 'dir')
  }
  for (const dir of readdirSync(packages, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue
    const base = join(packages, dir.name)
    const file = join(base, 'package.json')
    const pkg = json(file)
    assert.equal(pkg.version, version, pkg.name)
    assert.equal(pkg.private, true, pkg.name)
    symlinkSync(base, join(modules, pkg.name), 'dir')
    if (dir.name === 'create-bingox') continue
    if (dir.name === 'core') {
      assert.match(pkg.previewVersion, /^\d+\.\d+\.\d+-dev\.\d+$/)
      delete pkg.previewVersion
      for (const name of previews) {
        assert.ok(Object.hasOwn(pkg.exports, './' + name))
        delete pkg.exports['./' + name]
        rmSync(join(base, 'src', name + '.ts'))
      }
      assert.deepEqual(Object.keys(pkg.exports).sort(), [...stable].sort())
      writeFileSync(file, JSON.stringify(pkg, null, 2) + '\n')
    }
    for (const source of readdirSync(join(base, 'src'))) {
      if (!source.endsWith('.ts')) continue
      const path = join(base, 'src', source)
      writeFileSync(path, stableSource(readFileSync(path, 'utf8'), path))
    }
  }
  execFileSync(process.execPath, [resolve('node_modules/typescript/bin/tsc'), '-b'], {
    cwd: root,
    stdio: 'inherit',
  })
  execFileSync(process.execPath, [resolve('scripts/size.mjs')], { cwd: root, stdio: 'inherit' })
  return packages
}
