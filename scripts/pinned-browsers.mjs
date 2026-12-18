import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { release } from 'node:os'
import { dirname, join } from 'node:path'
import { chromium, firefox, webkit } from 'playwright'

// Resolve the core used by this exact Playwright install, including under pnpm.
const require = createRequire(import.meta.url)
const playwright = require('../package.json').devDependencies.playwright
assert.equal(require('playwright/package.json').version, playwright, 'Reinstall locked Playwright')
const core = createRequire(require.resolve('playwright/package.json'))
assert.equal(core('playwright-core/package.json').version, playwright, 'Playwright core mismatch')
const root = dirname(core.resolve('playwright-core/package.json'))
const { browsers } = JSON.parse(readFileSync(join(root, 'browsers.json'), 'utf8'))

export function browserDetails(name, version) {
  const mode = name === 'chrome' ? 'system' : 'pinned'
  const executable =
    name === 'chromium' ? 'chromium-headless-shell' : name === 'chromium-full' ? 'chromium' : name
  const entry = browsers.find((item) => item.name === executable)
  if (mode === 'pinned') {
    assert(entry?.browserVersion && entry.revision, 'Missing Playwright pin for ' + executable)
    assert.equal(version, entry.browserVersion, 'Unexpected ' + executable + ' version')
  }
  return {
    name,
    version,
    mode,
    executable,
    revision: entry?.revision ?? null,
    playwright,
    platform: process.platform,
    arch: process.arch,
    osRelease: release(),
  }
}

export async function launchPinned(engine) {
  // Playwright's default headless Chromium uses the shell, not chromium.executablePath().
  const browser = await engine.launch({ headless: true })
  try {
    browserDetails(engine.name(), browser.version())
    return browser
  } catch (error) {
    await browser.close()
    throw error
  }
}

if (import.meta.main) {
  for (const engine of [chromium, firefox, webkit]) {
    const browser = await launchPinned(engine)
    console.log(browserDetails(engine.name(), browser.version()))
    await browser.close()
  }
}
