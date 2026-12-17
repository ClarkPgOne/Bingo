import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rename, rm } from 'node:fs/promises'
import { join } from 'node:path'

export const unpack = (file, path) =>
  execFileSync('tar', ['-xzOf', file, path], { maxBuffer: 16 * 1024 * 1024 })

function starterFiles(archive) {
  const files = execFileSync('tar', ['-tzf', archive], { encoding: 'utf8' })
    .split(/\r?\n/)
    .filter(
      (path) =>
        path &&
        !path.endsWith('/') &&
        !['package/package.json', 'package/README.md'].includes(path),
    )
    .sort()
  for (const required of [
    'package/index.mjs',
    'package/destination.mjs',
    'package/template/package.json',
  ]) {
    assert.ok(files.includes(required), required + ' missing from ' + archive)
  }
  return files
}

export function verifyStarters(npm, offline) {
  const paths = starterFiles(npm)
  assert.deepEqual(paths, starterFiles(offline), 'Starter file inventories differ')
  for (const path of paths) {
    assert.ok(
      unpack(npm, path).equals(unpack(offline, path)),
      path + ' differs across distributions',
    )
  }
}

// Only publish the completed build. An incremental copy would ship retired pages and assets.
export async function buildSite(dist, generate) {
  await mkdir(dist, { recursive: true })
  const staging = await mkdtemp(join(dist, '.site-'))
  const target = join(dist, 'site')
  try {
    await generate(staging)
    await rm(target, { recursive: true, force: true })
    await rename(staging, target)
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}
