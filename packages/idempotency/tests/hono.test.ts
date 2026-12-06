// The Hono middleware, on a real Hono app.
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { Hono } from 'hono'
import type { Context } from 'hono'
import { MemoryStore, idempotency } from '../src/index.ts'

const KEY = '"8e03978e-40d5-43e8-bc93-6894a57f9324"'

type Env = { Variables: { user: string | undefined } }

function app(options: { required?: boolean; saveServerErrors?: boolean } = {}) {
  let count = 0
  const hono = new Hono<Env>()
  hono.use('*', async (c, next) => {
    c.set('user', c.req.header('x-user'))
    await next()
  })
  hono.use(
    '*',
    idempotency<Context<Env>>({
      store: new MemoryStore(),
      scope: c => c.get('user'),
      ...options,
    }),
  )
  hono.post('/orders', async c => {
    count += 1
    const body = await c.req.json<{ qty: number }>()
    if (c.req.header('x-throw')) throw new Error('boom')
    c.header('Location', `/orders/${40 + count}`)
    c.header('Set-Cookie', `session=${count}`)
    const status = Number(c.req.header('x-status') ?? 201) as 201
    return c.json({ id: 40 + count, qty: body.qty }, status)
  })
  hono.get('/orders', c => c.text('list'))
  return {
    request: (init: { body?: unknown; headers?: Record<string, string> } = {}) =>
      hono.request('/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': KEY, ...init.headers },
        body: JSON.stringify(init.body ?? { qty: 1 }),
      }),
    get count() {
      return count
    },
  }
}

describe('idempotency() for Hono', () => {
  test('a retry gets the saved response, and the handler runs one time', async () => {
    const a = app()
    const first = await a.request()
    assert.equal(first.status, 201)
    assert.deepEqual(await first.json(), { id: 41, qty: 1 })
    assert.equal(first.headers.get('set-cookie'), 'session=1')
    const retry = await a.request()
    assert.equal(retry.status, 201)
    assert.equal(retry.headers.get('idempotent-replayed'), 'true')
    assert.equal(retry.headers.get('location'), '/orders/41')
    assert.equal(retry.headers.get('set-cookie'), null)
    assert.deepEqual(await retry.json(), { id: 41, qty: 1 })
    assert.equal(a.count, 1)
  })

  test('a problem stops the request before the handler', async () => {
    const a = app()
    await a.request({ body: { qty: 1 } })
    const reused = await a.request({ body: { qty: 2 } })
    assert.equal(reused.status, 422)
    assert.equal(reused.headers.get('content-type'), 'application/problem+json')
    assert.equal(a.count, 1)
  })

  test('a required app refuses a request with no key', async () => {
    const a = app({ required: true })
    const response = await a.request({ headers: { 'Idempotency-Key': '' } })
    assert.equal(response.status, 400)
    assert.equal(a.count, 0)
  })

  test('an error of the handler releases the key', async () => {
    const a = app()
    assert.equal((await a.request({ headers: { 'X-Throw': '1' } })).status, 500)
    assert.equal((await a.request()).status, 201)
    assert.equal(a.count, 2)
  })

  test('saveServerErrors saves a 500 of the handler', async () => {
    const a = app({ saveServerErrors: true })
    await a.request({ headers: { 'X-Status': '500' } })
    const retry = await a.request()
    assert.equal(retry.status, 500)
    assert.equal(retry.headers.get('idempotent-replayed'), 'true')
    assert.equal(a.count, 1)
  })

  test('the scope hook reads the Hono context', async () => {
    const a = app()
    await a.request({ headers: { 'X-User': 'a' } })
    await a.request({ headers: { 'X-User': 'b' } })
    assert.equal(a.count, 2)
  })

  test('a GET passes', async () => {
    const hono = new Hono()
    hono.use('*', idempotency({ store: new MemoryStore() }))
    hono.get('/', c => c.text('ok'))
    assert.equal(await (await hono.request('/')).text(), 'ok')
  })
})
