import { defineConfig } from 'vite'
import bingo from '@bingo/vite-plugin'

export default defineConfig({
  base: './',
  plugins: [bingo()],
  build: { target: 'es2022' },
})
