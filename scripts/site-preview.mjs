import { pathToFileURL } from 'node:url'
import { preview } from 'vite'

export function start(port = 5177, base = '/') {
  return preview({
    configFile: false,
    appType: 'mpa',
    base,
    build: { outDir: 'dist/site' },
    preview: { host: '127.0.0.1', port, strictPort: port !== 0 },
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await start()
  server.printUrls()
}
