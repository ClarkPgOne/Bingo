// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'

function fixture(runtime = false) {
  const cwd = mkdtempSync(join(tmpdir(), 'bingo-report-'))
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true }))
  const dir = join(cwd, 'test-results/browsers')
  mkdirSync(dir, { recursive: true })
  // Drop the historical adapter from every scene and proxy in both documents.
  const load = (name: string) =>
    JSON.parse(readFileSync(resolve('benchmarks/results', name), 'utf8'), (key, value) =>
      key === 'before' || (runtime && ['react', 'vue', 'solid'].includes(key)) ? undefined : value,
    )
  const summary = load('browsers.json')
  const samples = load('browsers-samples.json')
  function verify(mode = '--current') {
    writeFileSync(join(dir, 'browsers.json'), JSON.stringify(summary))
    writeFileSync(join(dir, 'browsers-samples.json'), JSON.stringify(samples))
    return spawnSync(process.execPath, [resolve('scripts/verify-browsers.mjs'), mode], {
      cwd,
      encoding: 'utf8',
    })
  }
  return { summary, samples, verify, report: join(dir, 'report.md') }
}

it('verifies a complete five-way snapshot and writes its report in the current directory', () => {
  const { verify, report, summary } = fixture()
  const result = verify()
  expect(result.status, result.stderr).toBe(0)
  const markdown = readFileSync(report, 'utf8').toLowerCase()
  const { bingo, native } = summary.browsers.chrome.scenes.tree
  expect(markdown).toContain((bingo.cold / native.cold).toFixed(2) + '×')
  expect(markdown).toContain((bingo.update * 1000).toFixed(3))
  expect(markdown).toContain((bingo.rss / 1048576).toFixed(2))
  expect(markdown).toContain(bingo.fps.toFixed(1))
  expect(markdown.match(/\| \*\*bingox\*\* \|/g)).toHaveLength(9)
  for (const name of ['chrome', 'firefox', 'webkit', 'native', 'bingox', 'react', 'vue', 'solid'])
    expect(markdown).toContain(name)
})

it('keeps full runtime samples separate from the five-way comparison', () => {
  const { verify, report, samples } = fixture(true)
  expect(verify().status).toBe(1)
  expect(existsSync(report)).toBe(false)
  const result = verify('--runtime')
  expect(result.status, result.stderr).toBe(0)
  const markdown = readFileSync(report, 'utf8')
  expect(markdown).toContain('npm run bench:runtime')
  expect(markdown).not.toMatch(/React |Solid |Vue /)
  samples.raw.firefox.scenes.deep.bingo.frames.times.pop()
  expect(verify('--runtime').status).toBe(1)
  expect(readFileSync(report, 'utf8')).toBe(markdown)
})

it.each(['summary', 'frames', 'proxy', 'mixed snapshots', 'smoke run', 'wrong adapters'])(
  'rejects invalid %s without publishing a report',
  (kind) => {
    const { summary, samples, verify, report } = fixture()
    if (kind === 'smoke run') summary.meta.coldRounds = samples.meta.coldRounds = 3
    if (kind === 'wrong adapters') delete samples.raw.webkit.scenes.tree.vue
    if (kind === 'summary') summary.browsers.firefox.scenes.tree.bingo.mount += 1
    if (kind === 'frames') samples.raw.webkit.scenes.form.solid.frames.times.pop()
    if (kind === 'proxy') samples.raw.chrome.proxy.bingo[0].total += 1
    if (kind === 'mixed snapshots') samples.meta.date = '2000-01-01T00:00:00.000Z'
    const result = verify()
    expect(result.status).toBe(1)
    if (kind === 'mixed snapshots') expect(result.stderr).toMatch(/mixed snapshots/i)
    expect(existsSync(report)).toBe(false)
  },
)
