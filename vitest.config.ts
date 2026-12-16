import { defineConfig } from 'vitest/config'
import bingo from '@bingox/vite-plugin'

export default defineConfig({
  plugins: [bingo({ hydrate: (filename) => filename.endsWith('/hydration.test.tsx') })],
  test: { environment: 'jsdom', include: ['tests/**/*.test.{ts,tsx}'], restoreMocks: true },
})
