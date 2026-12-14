import { defineConfig } from 'vitest/config'
import bingo from '@bingo/vite-plugin'

export default defineConfig({
  plugins: [bingo()],
  test: { environment: 'jsdom', include: ['tests/**/*.test.{ts,tsx}'], restoreMocks: true },
})
