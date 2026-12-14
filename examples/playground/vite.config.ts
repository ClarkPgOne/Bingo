import { defineConfig } from 'vite'
import bingo from '@bingo/vite-plugin'

export default defineConfig({
  plugins: [bingo()],
  build: { target: 'es2022', sourcemap: true },
})
