import { defineConfig } from 'vite'
import bingox from '@bingox/vite-plugin'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

export default defineConfig({
  define: { __BINGO_VERSION__: JSON.stringify(version) },
  plugins: [bingox({ debug: (file) => /\/demos\/(Counter|Cart)\.tsx$/.test(file) })],
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL('./index.html', import.meta.url)),
        grid: fileURLToPath(new URL('./grid.html', import.meta.url)),
      },
    },
  },
})
