import { defineConfig } from 'vite'
import bingox from '@bingox/vite-plugin'

export default defineConfig({
  base: './',
  plugins: [bingox()],
  build: { target: 'es2022' },
})
