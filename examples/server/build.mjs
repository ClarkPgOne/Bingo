import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import bingo from '@bingo/vite-plugin'

function config() {
  return {
    root: fileURLToPath(new URL('.', import.meta.url)),
    configFile: false,
    publicDir: false,
    plugins: [bingo({ server: true, hydrate: true })],
  }
}

// Build index.html as the client entry so Vite rewrites script and stylesheet URLs.
await build({
  ...config(),
  build: { outDir: 'dist/client', manifest: true },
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
