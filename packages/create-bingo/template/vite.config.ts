import { defineConfig } from 'vite'
import bingo from '@bingo/vite-plugin'

export default defineConfig({ plugins: [bingo({ hot: true })] })
