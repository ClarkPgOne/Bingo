import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { buildSite, verifyStarters } from './release-files.mjs'
import { stableSource } from './stable.mjs'

test('release selection preserves unmarked code and handles multiple preview blocks', () => {
  const example = [
    'const a = 1',
    ' // @preview-start',
    'preview()',
    '// @preview-end',
    'const b = 2',
    '// @preview-start',
    '// @preview-end',
    '',
  ].join('\r\n')
  assert.equal(stableSource(example, 'example.ts'), 'const a = 1\r\nconst b = 2\r\n')
})

test('release selection rejects unbalanced, nested or misspelled markers', () => {
  for (const text of [
    '// @preview-start',
    '// @preview-end',
    '// @preview-start\n// @preview-start\n// @preview-end',
    '// @preview-close',
    'invoke() // @preview-start',
  ]) {
    assert.throws(() => stableSource(text, 'example.ts'), /example.ts/)
  }
})

function scratch(t) {
  const root = mkdtempSync(join(tmpdir(), 'bingox-release-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}

test('starter parity checks all CLI and template paths and bytes', (t) => {
  const root = scratch(t)
  const pack = (name, changes = {}) => {
    const dir = join(root, name)
    const files = {
      'README.md': name,
      'package.json': JSON.stringify({ name }),
      'index.mjs': 'cli',
      'destination.mjs': 'destination',
      'template/package.json': '{}',
      'template/vendor/core/forms.js': 'forms',
      'template/vendor/core/components.d.ts': 'types',
      ...changes,
    }
    for (const [file, contents] of Object.entries(files)) {
      const dest = join(dir, 'package', file)
      mkdirSync(dirname(dest), { recursive: true })
      writeFileSync(dest, contents)
    }
    const archive = join(root, name + '.tgz')
    execFileSync('tar', ['-czf', archive, '-C', dir, 'package'], {
      env: { ...process.env, COPYFILE_DISABLE: '1' },
    })
    return archive
  }
  const baseline = pack('npm')
  verifyStarters(baseline, pack('offline'))
  for (const file of [
    'destination.mjs',
    'template/vendor/core/forms.js',
    'template/vendor/core/components.d.ts',
  ]) {
    const changed = pack('changed-' + file.split('/').pop(), { [file]: 'changed' })
    assert.throws(
      () => verifyStarters(baseline, changed),
      (error) => error.message.includes(file),
    )
  }
  const extra = pack('extra', { 'template/retired.css': 'css' })
  assert.throws(() => verifyStarters(baseline, extra), /inventories differ/)
  assert.throws(() => verifyStarters(extra, baseline), /inventories differ/)
})

test('site rebuilds replace retired files without touching other artifacts', async (t) => {
  const dist = scratch(t)
  writeFileSync(join(dist, 'other'), 'keep')
  await buildSite(dist, (output) => {
    mkdirSync(join(output, 'assets'))
    writeFileSync(join(output, 'assets', 'retired.js'), 'old')
    writeFileSync(join(output, 'retired.html'), 'old')
  })
  await assert.rejects(
    buildSite(dist, async () => {
      throw new Error('build failed')
    }),
    /build failed/,
  )
  assert.equal(readFileSync(join(dist, 'site', 'retired.html'), 'utf8'), 'old')
  await buildSite(dist, (output) => writeFileSync(join(output, 'index.html'), 'new'))
  assert.deepEqual(readdirSync(join(dist, 'site')), ['index.html'])
  assert.deepEqual(readdirSync(dist).sort(), ['other', 'site'])
  assert.equal(readFileSync(join(dist, 'other'), 'utf8'), 'keep')
})
