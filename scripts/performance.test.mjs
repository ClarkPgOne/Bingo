import assert from 'node:assert/strict'
import { test } from 'node:test'
import { legacyImports } from './bench-imports.mjs'
import { browserDetails, launchPinned } from './pinned-browsers.mjs'
import { compare } from './performance.mjs'

const pairs = (baseline, current, n = 16) =>
  Array.from({ length: n }, () => ({ baseline, current }))

test('detects a persistent slowdown and uses the exact upper tail', () => {
  const result = compare([...pairs(1, 1.25, 14), ...pairs(1, 1, 2)])
  assert.equal(result.regression, true)
  assert.equal(result.ratio, 1.25)
  assert.equal(result.hits, 14)
  assert.equal(result.p, (120 + 16 + 1) / 65536)
})

test('requires both an absolute and a relative increase', () => {
  assert.equal(compare(pairs(2, 2.2)).regression, false)
  assert.equal(compare(pairs(0.01, 0.029)).regression, false)
  assert.equal(compare(pairs(0.2, 0.23)).regression, true)
  assert.equal(compare(pairs(2, 1)).regression, false)
})

test('keeps tied clock readings and ignores sporadic slow samples', () => {
  const result = compare([...pairs(1, 2, 13), ...pairs(1, 1, 3)])
  assert.equal(result.regression, false)
  assert.equal(result.hits, 13)
  assert.equal(compare([...pairs(1, 1, 15), ...pairs(0, 100, 1)]).regression, false)
})

test('compares matching pairs rather than separately ordered samples', () => {
  const samples = pairs(1, 1.5, 8).concat(pairs(2, 3, 8))
  assert.equal(compare(samples).regression, true)
  const reversed = samples.map(({ baseline }, i) => ({
    baseline,
    current: samples.at(-1 - i).current,
  }))
  assert.equal(compare(reversed).regression, false)
})

test('rejects missing, invalid and inadequate measurements', () => {
  for (const bad of [NaN, Infinity, undefined, -1, 0]) assert.throws(() => compare(pairs(1, bad)))
  for (const n of [0, 8, 15, 202]) assert.throws(() => compare(pairs(1, 1, n)))
})

test('requires more than one clock tick when time is quantized', () => {
  assert.equal(compare(pairs(1, 2.000000000000001), 1).regression, false)
  assert.equal(compare(pairs(6 / 24, 7 / 24), 1 / 24).regression, false)
  assert.equal(compare(pairs(6 / 24, 8 / 24), 1 / 24).regression, true)
})

test('adapts package imports for pre-rename builds without changing the measured data', () => {
  const view = `import { mount } from 'bingox'
import { reactive } from "@bingox/store"
import { compile } from '@bingox/compiler'
const label = 'from "bingox"'`
  const legacy = `import { mount } from '@bingo/core'
import { reactive } from "@bingo/store"
import { compile } from '@bingo/compiler'
const label = 'from "bingox"'`
  assert.equal(legacyImports(view), legacy)
  assert.equal(legacyImports(legacy), legacy)
})

// A Playwright update must include deliberate review of the browser matrix.
test('records the pinned headless executables and their build revisions', () => {
  for (const [name, version, executable, revision] of [
    ['chromium', '140.0.7339.186', 'chromium-headless-shell', '1193'],
    ['chromium-full', '140.0.7339.186', 'chromium', '1193'],
    ['firefox', '141.0', 'firefox', '1490'],
    ['webkit', '26.0', 'webkit', '2203'],
  ]) {
    const details = browserDetails(name, version)
    assert.equal(details.playwright, '1.55.1')
    assert.equal(details.executable, executable)
    assert.equal(details.mode, 'pinned')
    assert.equal(details.revision, revision)
    assert.equal(details.platform, process.platform)
    assert.equal(details.arch, process.arch)
    assert.ok(details.osRelease)
    assert.throws(() => browserDetails(name, version + '.1'), /Unexpected/)
  }
  const diagnostic = browserDetails('chrome', '159.0.0.0')
  assert.equal(diagnostic.mode, 'system')
  assert.equal(diagnostic.revision, null)
})

test('closes a mismatched binary and never retries with a system channel', async () => {
  let closed = false
  const launches = []
  const engine = {
    name: () => 'chromium',
    launch: async (options) => {
      launches.push(options)
      return {
        version: () => '159.0.0.0',
        close: async () => {
          closed = true
        },
      }
    },
  }
  await assert.rejects(launchPinned(engine), /Unexpected chromium-headless-shell version/)
  assert.equal(closed, true)
  assert.deepEqual(launches, [{ headless: true }])
})
