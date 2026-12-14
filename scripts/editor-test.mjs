import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { compile } from '@bingo/compiler'
import { transformSync } from 'esbuild'

const snippets = JSON.parse(
  execFileSync('python3', ['-I', 'tools/vscode/vsix.py', '--verify'], { encoding: 'utf8' }),
)
const manifest = JSON.parse(readFileSync('tools/vscode/package.json', 'utf8'))
assert.deepEqual(manifest.contributes, { snippets: [{ path: './bingo.code-snippets' }] })
for (const key of ['activationEvents', 'main', 'browser', 'scripts', 'dependencies'])
  assert.ok(!Object.hasOwn(manifest, key), key)

const prefixes = new Set()
for (const { scope, prefix, body } of Object.values(snippets)) {
  assert.equal(scope, 'javascriptreact,typescriptreact')
  assert.match(prefix, /^bg-[a-z]+$/)
  assert.ok(!prefixes.has(prefix), prefix)
  prefixes.add(prefix)
  // Accept only plain numbered fields, mirrors and one final cursor position.
  const defaults = new Map([['0', '']])
  const text = body.join('\n')
  assert.equal(text.match(/\$0/g)?.length, 1)
  const source = text.replace(/\$\{(\d+):([^{}$]+)\}|\$(\d+)/g, (_, id, value, mirror) => {
    if (id) {
      assert.equal(Number(id), defaults.size, prefix)
      defaults.set(id, value)
      return value
    }
    assert.ok(defaults.has(mirror), prefix)
    return defaults.get(mirror)
  })
  assert.ok(!source.includes('$'), prefix)
  for (const ext of ['jsx', 'tsx']) {
    const server = prefix === 'bg-ssr'
    const { code } = compile(source, { filename: prefix + '.' + ext, server })
    assert.ok(code.includes(server ? '@bingo/core/server' : '@bingo/core'), prefix)
    if (prefix === 'bg-form') assert.ok(code.includes('@bingo/core/forms'))
    transformSync(code, { loader: ext === 'tsx' ? 'ts' : 'js', target: 'es2022' })
  }
}
assert.deepEqual([...prefixes].sort(), [
  'bg-cleanup',
  'bg-counter',
  'bg-derived',
  'bg-form',
  'bg-list',
  'bg-router',
  'bg-ssr',
])
console.log(
  'VSIX structure, XML, language scopes and ' + prefixes.size + ' JSX/TSX snippets verified',
)
