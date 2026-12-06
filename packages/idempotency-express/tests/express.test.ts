// The Express middleware, on a real Express app with its body parsers and multer: Express 5 in
// the newest lane, Express 4 in the previous lane (protocol/support.json).
import { describe, test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { AddressInfo } from 'node:net'
import express from 'express'
import type { Express, NextFunction, Request, Response } from 'express'
import multer from 'multer'
import { MemoryStore } from '@ember-formwright/idempotency'
import { idempotency } from '../src/index.ts'
import type { ExpressIdempotencyOptions } from '../src/index.ts'

const KEY = '"8e03978e-40d5-43e8-bc93-6894a57f9324"'
const servers: Array<{ close(): void; closeAllConnections(): void }> = []
after(() => {
  for (const server of servers) {
    server.closeAllConnections()
    server.close()
  }
})

async function listen(app: Express): Promise<string> {
  const server = app.listen(0, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  servers.push(server)
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
}

/** An app with the middleware first, then the body parsers, then a JSON route. */
async function app(options: Partial<ExpressIdempotencyOptions<Request>> = {}) {
  let count = 0
  const a = express()
  // The default error handler writes no stack trace in the test env.
  a.set('env', 'test')
  a.use((req: Request & { user?: unknown }, _res, next) => {
    // As Passport does: the user is on the request before the middleware.
    const user = req.get('x-user')
    if (user) req.user = { id: user }
    next()
  })
  a.use(idempotency<Request>({ store: new MemoryStore(), onEvent: () => undefined, ...options }))
  a.use(express.json())
  // Express 4 does not catch the rejection of an async handler, so the handler gives each error
  // to next(). Express 5 also catches a rejection, but next() works on the two majors.
  a.post('/orders', async (req, res, next) => {
    try {
      count += 1
      const delay = Number(req.get('x-delay') ?? 0)
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
      if (req.get('x-throw')) throw new Error('boom')
      res.status(Number(req.get('x-status') ?? 201))
      res.set('Location', `/orders/${40 + count}`)
      res.set('X-Request-Id', String(count))
      res.cookie('session', String(count))
      res.json({
        id: 40 + count,
        qty: req.body.qty,
        padding: 'x'.repeat(Number(req.get('x-size') ?? 0)),
      })
    } catch (error) {
      next(error)
    }
  })
  const url = await listen(a)
  return {
    url,
    get count() {
      return count
    },
    post: (init: { body?: unknown; headers?: Record<string, string>; path?: string } = {}) =>
      fetch(`${url}${init.path ?? '/orders'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': KEY, ...init.headers },
        body: JSON.stringify(init.body ?? { qty: 1 }),
      }),
  }
}

describe('idempotency() for Express', () => {
  test('a retry gets the saved response, and the handler runs one time', async () => {
    const a = await app()
    const first = await a.post()
    assert.equal(first.status, 201)
    const body = await first.text()
    assert.deepEqual(JSON.parse(body), { id: 41, qty: 1, padding: '' })
    assert.match(first.headers.get('set-cookie') ?? '', /session=1/)
    const retry = await a.post()
    assert.equal(retry.status, 201)
    assert.equal(retry.headers.get('idempotent-replayed'), 'true')
    assert.equal(retry.headers.get('location'), '/orders/41')
    assert.equal(retry.headers.get('content-type'), first.headers.get('content-type'))
    assert.equal(retry.headers.get('set-cookie'), null)
    assert.equal(retry.headers.get('x-request-id'), null)
    assert.equal(await retry.text(), body)
    assert.equal(a.count, 1)
  })

  test('a retry during the first request gets 409 in-progress', async () => {
    const a = await app()
    const first = a.post({ headers: { 'X-Delay': '300' } })
    await new Promise(resolve => setTimeout(resolve, 100))
    const retry = await a.post()
    assert.equal(retry.status, 409)
    assert.equal(retry.headers.get('content-type'), 'application/problem+json')
    assert.equal(retry.headers.get('retry-after'), '1')
    assert.equal((await first).status, 201)
    assert.equal(a.count, 1)
  })

  test('a key with another body gets 422 key-reused', async () => {
    const a = await app()
    await a.post({ body: { qty: 1 } })
    const reused = await a.post({ body: { qty: 2 } })
    assert.equal(reused.status, 422)
    assert.equal(
      ((await reused.json()) as { title: string }).title,
      'Idempotency-Key is already used',
    )
    assert.equal(a.count, 1)
  })

  test('a required route refuses no key and a key out of the format with 400', async () => {
    const a = await app({ required: ['/orders'] })
    const missing = await a.post({ headers: { 'Idempotency-Key': '' } })
    assert.equal(missing.status, 400)
    assert.match(((await missing.json()) as { type: string }).type, /#missing-key$/)
    const invalid = await a.post({ headers: { 'Idempotency-Key': '"abc"' } })
    assert.equal(invalid.status, 400)
    assert.match(((await invalid.json()) as { type: string }).type, /#invalid-key$/)
    assert.equal(a.count, 0)
  })

  test('a mounted middleware matches required paths on the full path', async () => {
    const a = express()
    a.use('/api', idempotency({ store: new MemoryStore(), required: ['/api/orders'] }))
    a.post('/api/orders', (_req, res) => {
      res.status(201).end()
    })
    const url = await listen(a)
    assert.equal((await fetch(`${url}/api/orders`, { method: 'POST' })).status, 400)
  })

  test('a 5xx of the handler releases the key', async () => {
    const a = await app()
    assert.equal((await a.post({ headers: { 'X-Status': '503' } })).status, 503)
    assert.equal((await a.post()).status, 201)
    assert.equal(a.count, 2)
  })

  test('an exception of the handler releases the key', async () => {
    const a = await app()
    assert.equal((await a.post({ headers: { 'X-Throw': '1' } })).status, 500)
    const retry = await a.post()
    assert.equal(retry.status, 201)
    assert.equal(retry.headers.get('idempotent-replayed'), null)
    assert.equal(a.count, 2)
  })

  test('the default scope is req.user, so two users with one key get two records', async () => {
    const a = await app()
    await a.post({ headers: { 'X-User': 'ada' } })
    await a.post({ headers: { 'X-User': 'grace' } })
    const replay = await a.post({ headers: { 'X-User': 'ada' } })
    assert.equal(replay.headers.get('idempotent-replayed'), 'true')
    assert.equal(a.count, 2)
  })

  test('the scope hook gets the Express request', async () => {
    const a = await app({ scope: req => req.get('x-tenant') })
    await a.post({ headers: { 'X-Tenant': 'a' } })
    await a.post({ headers: { 'X-Tenant': 'b' } })
    assert.equal(a.count, 2)
  })

  test('saveHeaders keeps more headers, and the replay has the saved status', async () => {
    const a = await app({ saveHeaders: ['X-Request-Id'] })
    await a.post({ headers: { 'X-Status': '202' } })
    const retry = await a.post()
    assert.equal(retry.status, 202)
    assert.equal(retry.headers.get('x-request-id'), '1')
  })

  test('a response over maxResponseBytes replays its status and headers with an empty body', async () => {
    const a = await app({ maxResponseBytes: 100 })
    const first = await a.post({ headers: { 'X-Size': '500' } })
    assert.ok((await first.text()).length > 500)
    const retry = await a.post()
    assert.equal(retry.status, 201)
    assert.equal(retry.headers.get('location'), '/orders/41')
    assert.equal(await retry.text(), '')
  })

  test('multer after the middleware gets the whole file, and a new boundary is a replay', async () => {
    let count = 0
    const a = express()
    a.use(idempotency({ store: new MemoryStore() }))
    a.post('/uploads', multer().single('file'), (req, res) => {
      count += 1
      const file = req.file as Express.Multer.File
      res.status(201).json({
        note: req.body.note,
        size: file.size,
        sha256: createHash('sha256').update(file.buffer).digest('hex'),
      })
    })
    const url = await listen(a)
    const bytes = new Uint8Array(300_000).map((_, i) => i % 251)
    const send = () => {
      const form = new FormData()
      form.set('note', 'oak')
      form.set('file', new Blob([bytes]), 'table.bin')
      return fetch(`${url}/uploads`, {
        method: 'POST',
        headers: { 'Idempotency-Key': KEY },
        body: form,
      })
    }
    const first = await send()
    assert.deepEqual(await first.json(), {
      note: 'oak',
      size: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    })
    const retry = await send()
    assert.equal(retry.headers.get('idempotent-replayed'), 'true')
    assert.equal(count, 1)
  })

  test('a body parser before the middleware gives an error, not a fingerprint of nothing', async () => {
    const a = express()
    a.use(express.json())
    a.use(idempotency({ store: new MemoryStore() }))
    a.post('/orders', (_req, res) => {
      res.status(201).end()
    })
    a.use((error: Error, _req: Request, res: Response, _next: NextFunction) => {
      res.status(500).send(error.message)
    })
    const url = await listen(a)
    const response = await fetch(`${url}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': KEY },
      body: '{"qty":1}',
    })
    assert.equal(response.status, 500)
    assert.match(await response.text(), /Mount the middleware before the body parsers/)
  })

  test('the raw body of a verify hook works when the parser runs first', async () => {
    let count = 0
    const a = express()
    a.use(
      express.json({
        verify: (req, _res, buffer) => {
          ;(req as Request & { rawBody?: Buffer }).rawBody = buffer
        },
      }),
    )
    a.use(idempotency({ store: new MemoryStore() }))
    a.post('/orders', (req, res) => {
      count += 1
      res.status(201).json(req.body)
    })
    const url = await listen(a)
    const send = (qty: number) =>
      fetch(`${url}/orders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': KEY },
        body: JSON.stringify({ qty }),
      })
    assert.equal((await send(1)).status, 201)
    assert.equal((await send(1)).headers.get('idempotent-replayed'), 'true')
    assert.equal((await send(2)).status, 422)
    assert.equal(count, 1)
  })

  test('a GET passes', async () => {
    const a = express()
    a.use(idempotency({ store: new MemoryStore() }))
    a.get('/', (_req, res) => {
      res.send('ok')
    })
    const url = await listen(a)
    assert.equal(await (await fetch(url, { headers: { 'Idempotency-Key': KEY } })).text(), 'ok')
  })
})
