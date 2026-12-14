import { fileURLToPath, pathToFileURL } from 'node:url'
import { preview } from 'vite'

// A multi-page preview returns a 404 for unknown routes instead of the app shell.
export function start(port = 5176, base = '/') {
  return preview({
    root: fileURLToPath(new URL('.', import.meta.url)),
    configFile: false,
    appType: 'mpa',
    base,
    publicDir: false,
    build: { outDir: 'dist/static' },
    preview: { host: '127.0.0.1', port, strictPort: port !== 0 },
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await start()
  server.printUrls()
}
