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
const budget = 4.5 * 1024
const size = gzipSync(code, { level: 9 }).byteLength
await mkdir('dist', { recursive: true })
await writeFile('dist/bingox.min.js', code)
console.log(
  'Full bingox  |  ' +
    code.byteLength +
    ' B minified  |  ' +
    size +
    ' B gzip  |  limit ' +
    budget +
    ' B',
)
if (size > budget) throw new Error('BingoX runtime exceeds 4.5 KiB gzip')
