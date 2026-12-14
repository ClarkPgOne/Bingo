import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const skip = new Set([
  '.git',
  'node_modules',
  'dist',
  'test-results',
  '.pnpm-store',
  'coverage',
  '.vite',
])
const cjk = /[\p{Script=Han}\u3000-\u303f\uff01-\uff60]|\bzh-(?:CN|Hans|Hant|TW)\b/iu
const violations = []
let count = 0
function inspect(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue
    const path = join(dir, entry.name)
    if (cjk.test(entry.name)) violations.push(path)
    if (entry.isDirectory()) inspect(path)
    else if (
      entry.isFile() &&
      /(?:\.(?:[cm]?[jt]sx?|md|css|html|json|ya?ml|txt|svg|py|code-snippets)|^\.gitignore|^\.prettierignore)$/.test(
        entry.name,
      )
    ) {
      count++
      const lines = readFileSync(path, 'utf8').split('\n')
      for (let i = 0; i < lines.length; i++)
        if (cjk.test(lines[i])) violations.push(path + ':' + (i + 1))
    }
  }
}
inspect('.')
if (violations.length)
  throw new Error('Expected English project text in:\n' + violations.join('\n'))
console.log('Checked ' + count + ' project files for Chinese text and locale tags')
