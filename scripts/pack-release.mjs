import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const { version, engines } = json('package.json')
const manifests = readdirSync('packages', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name)
  .sort()
  .map((dir) => [dir, json('packages/' + dir + '/package.json')])
const names = new Set(manifests.map(([, pkg]) => pkg.name))
const output = resolve('dist/release', version)
const temp = mkdtempSync(join(tmpdir(), 'bingo-pack-'))
const checksums = []
mkdirSync(output, { recursive: true })

try {
  for (const [dir, pkg] of manifests) {
    const src = resolve('packages', dir)
    const dest = join(temp, dir)
    assert.equal(pkg.version, version, pkg.name)
    assert.equal(pkg.license, 'MIT')
    mkdirSync(dest)
    copyFileSync('LICENSE', join(dest, 'LICENSE'))
    pkg.repository = {
      type: 'git',
      url: 'git+https://github.com/ClarkPgOne/Bingo.git',
      directory: 'packages/' + dir,
    }
    pkg.homepage = 'https://github.com/ClarkPgOne/Bingo#readme'
    if (dir === 'create-bingo') {
      // Assemble the starter once. npm ignores nested .gitignore files.
      execFileSync(process.execPath, [join(src, 'index.mjs'), join(dest, 'template')])
      rmSync(join(dest, 'template', '.gitignore'))
      copyFileSync(join(src, 'portable.mjs'), join(dest, 'index.mjs'))
      copyFileSync(join(src, 'destination.mjs'), join(dest, 'destination.mjs'))
      pkg.files = ['index.mjs', 'destination.mjs', 'template']
      pkg.engines = engines
      delete pkg.dependencies
    } else {
      const dist = join(dest, 'dist')
      mkdirSync(dist)
      // Package from the package's source file list to exclude stale compiler output.
      for (const name of readdirSync(join(src, 'src'))) {
        if (!name.endsWith('.ts')) continue
        for (const suffix of ['.js', '.d.ts']) {
          const path = name.slice(0, -3) + suffix
          const code = readFileSync(join(src, 'dist', path), 'utf8').replace(
            /\/\/# sourceMappingURL=.*/g,
            '',
          )
          writeFileSync(join(dist, path), code)
        }
      }
      if (dir === 'core')
        for (const file of ['form.css', 'dense.css'])
          copyFileSync(join(src, file), join(dest, file))
      for (const [name, spec] of Object.entries(pkg.dependencies ?? {})) {
        if (spec === 'workspace:*' && names.has(name)) pkg.dependencies[name] = version
      }
    }
    const manifest = JSON.stringify(pkg, null, 2) + '\n'
    assert.ok(!manifest.includes('workspace:'), pkg.name)
    writeFileSync(join(dest, 'package.json'), manifest)
    const [archive] = JSON.parse(
      execFileSync(
        'npm',
        ['pack', '--json', '--offline', '--ignore-scripts', '--pack-destination', output],
        { cwd: dest, encoding: 'utf8' },
      ),
    )
    const files = new Set(archive.files.map((f) => f.path))
    assert.ok(files.has('LICENSE') && files.has('package.json'))
    for (const entry of Object.values(pkg.exports ?? {})) {
      for (const file of typeof entry === 'string' ? [entry] : Object.values(entry)) {
        assert.ok(files.has(file.slice(2)), pkg.name + ' missing ' + file)
      }
    }
    const digest = createHash('sha256')
      .update(readFileSync(join(output, archive.filename)))
      .digest('hex')
    checksums.push(digest + '  ' + archive.filename)
  }
  writeFileSync(join(output, 'SHA256SUMS'), checksums.join('\n') + '\n')
  console.log('Packed ' + checksums.length + ' packages into ' + output)
} finally {
  rmSync(temp, { recursive: true, force: true })
}
