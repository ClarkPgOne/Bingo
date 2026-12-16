import { build } from 'esbuild'
import { gzipSync } from 'node:zlib'
import { mkdir, writeFile } from 'node:fs/promises'

const result = await build({
  entryPoints: ['packages/core/dist/index.js'],
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  minify: true,
  write: false,
  metafile: true,
})
const external = Object.keys(result.metafile.inputs).filter((path) =>
  path.includes('node_modules/'),
)
if (external.length) throw new Error('Unexpected runtime dependencies: ' + external.join(', '))
const code = result.outputFiles[0].contents
const target = 4.5 * 1024
const budget = 5 * 1024
const size = gzipSync(code, { level: 9 }).byteLength
await mkdir('dist', { recursive: true })
await writeFile('dist/bingo.min.js', code)
console.log(
  'Full @bingo/core  |  ' +
    code.byteLength +
    ' B minified  |  ' +
    size +
    ' B gzip  |  target ' +
    target +
    ' B  |  limit ' +
    budget +
    ' B',
)
if (size > budget) throw new Error('Bingo runtime exceeds 5 KiB gzip')
if (size > target) console.warn('Core exceeds the 4.5 KiB target. Review the measured tradeoff.')
