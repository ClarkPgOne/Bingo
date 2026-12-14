import { defineConfig } from 'vite'
import bingo from '@bingo/vite-plugin'
import { fileURLToPath } from 'node:url'

export default defineConfig({
  plugins: [bingo({ debug: (file) => /\/demos\/(Counter|Cart)\.tsx$/.test(file) })],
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
