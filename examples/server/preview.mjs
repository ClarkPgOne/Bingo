import { respond } from './respond.mjs'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

const client = new URL('./dist/client/', import.meta.url)

// Read only the scripts and styles declared in the client build. Request paths
// are exact map keys and are never decoded or passed to the filesystem.
async function readAssets() {
  const manifest = JSON.parse(await readFile(new URL('.vite/manifest.json', client), 'utf8'))
  const assets = new Map()
  for (const { file, css = [] } of Object.values(manifest)) {
    for (const name of [file, ...css]) {
      if (!/^assets\/[\w-]+\.(js|css)$/.test(name) || assets.has('/' + name)) continue
      const type = name.endsWith('.css') ? 'text/css' : 'text/javascript'
      assets.set('/' + name, { type, body: await readFile(new URL(name, client)) })
    }
  }
  return assets
}

export async function start(port = 5175) {
  const [shell, assets, { render }] = await Promise.all([
    readFile(new URL('index.html', client), 'utf8'),
    readAssets(),
    import('./dist/server/entry-server.mjs'),
  ])
  if (!shell.includes('<!--page-->')) throw new Error('Missing page slot in built index.html')

  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Cache-Control', 'no-store')
    if (req.headers.host !== authority && req.headers.host !== 'localhost:' + boundPort)
      return res.writeHead(403).end()
    if (req.method !== 'GET' && req.method !== 'HEAD')
      return res.writeHead(405, { Allow: 'GET, HEAD' }).end()

    const [path] = req.url.split('?', 1)
    if (path === '/' || path === '/index.html') {
      try {
        await respond(res, shell, render, new URLSearchParams(req.url.slice(path.length)))
        return
      } catch (error) {
        console.error(error)
        return res.writeHead(500).end('Could not render page')
      }
    }
    const asset = assets.get(path)
    if (!asset) return res.writeHead(404).end()
    res.setHeader('Content-Type', asset.type + '; charset=utf-8')
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    res.end(asset.body)
  })
  server.listen(port, '127.0.0.1')
  await once(server, 'listening')
  const boundPort = server.address().port
  const authority = '127.0.0.1:' + boundPort
  const origin = 'http://' + authority + '/'
  return { origin, resolvedUrls: { local: [origin] }, close: () => server[Symbol.asyncDispose]() }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { origin } = await start()
  console.log('BingoX server preview at ' + origin)
}
