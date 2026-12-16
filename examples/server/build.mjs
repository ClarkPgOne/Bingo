import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import bingox from '@bingox/vite-plugin'

const generateStatic = process.argv.includes('--static')

function config() {
  return {
    root: fileURLToPath(new URL('.', import.meta.url)),
    configFile: false,
    publicDir: false,
    plugins: [bingox({ server: true, hydrate: true })],
  }
}

// Build index.html as the client entry so Vite rewrites script and stylesheet URLs.
await build({
  ...config(),
  base: generateStatic ? './' : '/',
  build: { outDir: generateStatic ? 'dist/static' : 'dist/client', manifest: !generateStatic },
})

// Bundle the renderer separately. Its modules must never be served to the browser.
await build({
  ...config(),
  ssr: { noExternal: true },
  build: {
    ssr: 'src/entry-server.tsx',
    outDir: 'dist/server',
    target: 'node22',
    rollupOptions: { output: { entryFileNames: 'entry-server.mjs' } },
  },
})

if (generateStatic) {
  const { staticPages } = await import('./dist/server/entry-server.mjs')
  const { generate } = await import('./static.mjs')
  await generate(staticPages)
}
