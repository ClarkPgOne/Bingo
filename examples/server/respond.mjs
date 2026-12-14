import { once } from 'node:events'

// Only the application shell is raw markup. The server renderer escapes view data
// before yielding each section and the next section waits for socket capacity.
export async function respond(res, shell, render, query) {
  const [open, close] = shell.split('<!--page-->')
  if (close === undefined) throw new Error('Missing page slot in HTML')
  const controller = new AbortController()
  const { signal } = controller
  const abort = () => controller.abort()
  res.once('close', abort)
  try {
    if (res.destroyed) return
    res.setHeader('Content-Type', 'text/html; charset=utf-8')
    if (res.req.method === 'HEAD') return res.end()
    let prefix = open
    for await (const chunk of render(query, signal)) {
      if (!res.write(prefix + chunk)) await once(res, 'drain', { signal })
      prefix = ''
    }
    res.end(prefix + close)
  } catch (error) {
    if (signal.aborted) return
    if (!res.headersSent) throw error
    console.error(error)
    res.destroy()
  } finally {
    res.off('close', abort)
  }
}
