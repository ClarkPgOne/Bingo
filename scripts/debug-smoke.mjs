import { createServer } from 'vite'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const server = await createServer({
  root: 'examples/playground',
  server: { host: '127.0.0.1', port: 0 },
})
try {
  await server.listen()
  const { stdout } = await promisify(execFile)(process.execPath, ['scripts/browser.mjs'], {
    env: { ...process.env, BINGO_TEST_URL: server.resolvedUrls.local[0], BINGO_TEST_TRACE: '1' },
  })
  console.log(stdout.trim())
} finally {
  await server.close()
}
