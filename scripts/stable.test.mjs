import assert from 'node:assert/strict'
import { test } from 'node:test'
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
