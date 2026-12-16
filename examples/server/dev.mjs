import { respond } from './respond.mjs'
import { readFile } from 'node:fs/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createServer } from 'vite'
import bingox from '@bingox/vite-plugin'

/** Local development example. Keep Vite's module loader on the loopback interface. */
export async function start(port = 5174) {
  const root = fileURLToPath(new URL('.', import.meta.url))
  const vite = await createServer({
    root,
    configFile: false,
    appType: 'custom',
    server: { host: '127.0.0.1', port, strictPort: port !== 0 },
    plugins: [
      bingox({ server: true, hydrate: true }),
      {
        name: 'paper-trail',
        configureServer(server) {
          server.middlewares.use(async (req, res, next) => {
            try {
              const url = new URL(req.url ?? '/', 'http://localhost')
              if (url.pathname !== '/' && url.pathname !== '/index.html') return next()
              const template = await readFile(new URL('./index.html', import.meta.url), 'utf8')
              const shell = await server.transformIndexHtml('/', template)
              const { render } = await server.ssrLoadModule('/src/entry-server.tsx')
              res.setHeader('Cache-Control', 'no-store')
              await respond(res, shell, render, url.searchParams)
            } catch (error) {
              server.ssrFixStacktrace(error)
              next(error)
            }
          })
        },
      },
    ],
  })
  await vite.listen()
  return vite
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await start()
  server.printUrls()
}
