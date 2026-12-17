import { DatabaseSync } from 'node:sqlite'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

function barrier() {
  const { promise, resolve } = Promise.withResolvers()
  return {
    release: resolve,
    wait: async () => {
      let timer
      try {
        await Promise.race([
          promise,
          new Promise((_, fail) => {
            timer = setTimeout(() => fail(new Error('Timed out waiting for a client')), 12000)
          }),
        ])
      } finally {
        clearTimeout(timer)
      }
    },
  }
}
const query = 'SELECT id, customer, units, amount, delivery, labels FROM orders ORDER BY id'
export function snapshot(file) {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return {
      available: db.prepare('SELECT available FROM stock').get().available,
      tokens: db.prepare('SELECT COUNT(DISTINCT token) AS total FROM orders').get().total,
      orders: db
        .prepare(query)
        .all()
        .map((row) => ({ ...row })),
    }
  } finally {
    db.close()
  }
}

export async function service(assets, file) {
  const db = new DatabaseSync(file)
  db.exec(
    'CREATE TABLE stock(available INTEGER NOT NULL CHECK(available >= 0)); INSERT INTO stock VALUES (5); CREATE TABLE orders(id INTEGER PRIMARY KEY,token TEXT NOT NULL UNIQUE,customer TEXT,units INTEGER,amount INTEGER,delivery TEXT,labels TEXT)',
  )
  // Hold the first checkout until both clients have submitted against the same stock.
  const arrivals = barrier(),
    started = barrier(),
    guard = barrier(),
    finished = barrier()
  const posts = [],
    errors = []
  let lost = false,
    active = 0,
    peak = 0
  const app = createServer(async (req, res) => {
    function json(data, code = 200) {
      res.writeHead(code, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(data))
    }
    try {
      res.setHeader('Cache-Control', 'no-store')
      const url = new URL(req.url, 'http://127.0.0.1').pathname
      if (url === '/api/stock') return json(db.prepare('SELECT available FROM stock').get())
      if (url === '/api/slow') {
        started.release()
        await guard.wait()
        json({ ok: true })
        finished.release()
        return
      }
      if (url === '/api/delivery') return json(['express', ''])
      if (url === '/api/orders' && req.method === 'GET') return json(db.prepare(query).all())
      if (url === '/api/orders' && req.method === 'POST') {
        let body = ''
        for await (const chunk of req) {
          body += chunk
          assert(body.length <= 4096)
        }
        const { token, customer, units, amount, delivery, labels } = JSON.parse(body)
        assert.match(token, /^[0-9a-f-]{36}$/i)
        assert(['Alex', 'Blair'].includes(customer))
        assert([2, 3].includes(units))
        assert.equal(amount, units * 1000)
        assert.equal(delivery, '')
        assert.equal(labels, 'fragile,gift')
        const post = { customer, units }
        posts.push(post)
        peak = Math.max(++active, peak)
        if (posts.length === 2) arrivals.release()
        await arrivals.wait()
        active--
        function reply(data, code) {
          post.status = code
          return json(data, code)
        }
        db.exec('BEGIN IMMEDIATE')
        try {
          const row = db.prepare('SELECT * FROM orders WHERE token=?').get(token)
          if (row) {
            assert.deepEqual(
              { ...row },
              { id: row.id, token, customer, units, amount, delivery, labels },
            )
            db.exec('COMMIT')
            return reply({ id: row.id }, 200)
          }
          if (
            !db
              .prepare('UPDATE stock SET available=available-? WHERE available>=?')
              .run(units, units).changes
          ) {
            db.exec('ROLLBACK')
            return reply({ error: 'Stock conflict' }, 409)
          }
          const { lastInsertRowid: id } = db
            .prepare(
              'INSERT INTO orders(token,customer,units,amount,delivery,labels) VALUES (?,?,?,?,?,?)',
            )
            .run(token, customer, units, amount, delivery, labels)
          db.exec('COMMIT')
          // Lose the receipt after commit. Retrying the same token must return the original order.
          if (units === 2 && !lost) {
            lost = true
            return reply({ error: 'Retry receipt' }, 503)
          }
          return reply({ id }, 201)
        } catch (error) {
          if (db.isTransaction) db.exec('ROLLBACK')
          throw error
        }
      }
      if (url.startsWith('/api/')) return json({ error: 'Unknown path' }, 404)
      if (url.startsWith('/assets/')) {
        assert.match(url, /^\/assets\/[\w.-]+\.js$/)
        res.setHeader('Content-Type', 'text/javascript')
        return res.end(readFileSync(join(assets, url)))
      }
      if (url === '/favicon.ico') {
        res.writeHead(204)
        return res.end()
      }
      res.setHeader('Content-Type', 'text/html')
      res.end(readFileSync(join(assets, 'index.html')))
    } catch (err) {
      errors.push(err.message)
      console.error(err)
      if (!res.headersSent) json({ error: 'Failed' }, 500)
    }
  })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  return {
    url: 'http://127.0.0.1:' + app.address().port,
    posts,
    errors,
    peak: () => peak,
    guardStarted: started.wait,
    resume: async () => {
      guard.release()
      await finished.wait()
    },
    close: async () => {
      guard.release()
      arrivals.release()
      app.closeAllConnections()
      await new Promise((r) => app.close(r))
      db.close()
    },
  }
}
