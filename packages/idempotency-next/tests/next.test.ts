import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { MemoryStore } from '@ember-formwright/idempotency'
import { createIdempotency, withIdempotency } from '../src/index.ts'

const KEY = '"8e03978e-40d5-43e8-bc93-6894a57f9324"'

/** A route handler with the signature of Next.js: the request, then the context with params. */
function route() {
  let count = 0
  const handler = async (request: Request, context: { params: Promise<{ id: string }> }) => {
    count += 1
    const { id } = await context.params
    return Response.json({ id, count, body: await request.json() }, { status: 201 })
  }
  return { handler, count: () => count }
}

const post = (body = { qty: 1 }) =>
  new Request('http://localhost/orders/7/items', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Idempotency-Key': KEY },
    body: JSON.stringify(body),
  })

const context = { params: Promise.resolve({ id: '7' }) }

describe('withIdempotency for Next.js', () => {
  test('a retry gets the saved response, and the context reaches the handler', async () => {
    const r = route()
    const POST = withIdempotency(r.handler, { store: new MemoryStore() })
    const first = await POST(post(), context)
    assert.deepEqual(await first.json(), { id: '7', count: 1, body: { qty: 1 } })
    const retry = await POST(post(), context)
    assert.equal(retry.headers.get('idempotent-replayed'), 'true')
    assert.deepEqual(await retry.json(), { id: '7', count: 1, body: { qty: 1 } })
    assert.equal(r.count(), 1)
  })
})

describe('createIdempotency', () => {
  test('route files share one engine and one store', async () => {
    const idempotent = createIdempotency({ store: new MemoryStore() })
    const a = route()
    const b = route()
    const POST = idempotent(a.handler)
    const PATCH = idempotent(b.handler)
    await POST(post(), context)
    await POST(post(), context)
    await PATCH(new Request(post(), { method: 'PATCH' }), context)
    assert.equal(a.count(), 1)
    assert.equal(b.count(), 1)
  })

  test('the scope hook gets the request', async () => {
    const idempotent = createIdempotency({
      store: new MemoryStore(),
      scope: request => request.headers.get('x-user'),
    })
    const r = route()
    const POST = idempotent(r.handler)
    const as = (user: string) => {
      const request = post()
      request.headers.set('x-user', user)
      return request
    }
    await POST(as('a'), context)
    await POST(as('b'), context)
    assert.equal(r.count(), 2)
  })

  test('an exception of the handler releases the key and goes on to Next.js', async () => {
    const idempotent = createIdempotency({ store: new MemoryStore() })
    let calls = 0
    const POST = idempotent(async () => {
      calls += 1
      throw new Error('boom')
    })
    await assert.rejects(POST(post()), /boom/)
    await assert.rejects(POST(post()), /boom/)
    assert.equal(calls, 2)
  })
})
