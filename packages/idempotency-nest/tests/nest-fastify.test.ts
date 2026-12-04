// The NestJS module on the Fastify platform. The interceptor reads the Node.js request and
// response from `raw`. Node.js does not run decorators, so the tests call each one.
import { describe, test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Body, Controller, Module, Post, Req, Res } from '@nestjs/common'
import type { LoggerService } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { FastifyAdapter } from '@nestjs/platform-fastify'
import type { NestFastifyApplication } from '@nestjs/platform-fastify'
import multipart from '@fastify/multipart'
import { MemoryStore } from '@ember-formwright/idempotency'
import { IdempotencyModule, Idempotent } from '../src/index.ts'

const KEY = '"8e03978e-40d5-43e8-bc93-6894a57f9324"'

/** The members of the reply of Fastify that the controller uses. */
interface Reply {
  status(code: number): Reply
  header(name: string, value: string): Reply
  type(type: string): Reply
  send(body: string): Reply
}

/** The member of the request of @fastify/multipart that the controller uses. */
interface MultipartRequest {
  file(): Promise<{ toBuffer(): Promise<Buffer> } | undefined>
}

function route(target: { prototype: object }, key: string, ...decorators: MethodDecorator[]) {
  const descriptor = Object.getOwnPropertyDescriptor(target.prototype, key) as PropertyDescriptor
  for (const decorator of decorators) decorator(target.prototype, key, descriptor)
}

function params(target: { prototype: object }, key: string, ...decorators: ParameterDecorator[]) {
  decorators.forEach((decorator, index) => decorator(target.prototype, key, index))
}

describe('IdempotencyModule on the Fastify platform', () => {
  let count = 0
  let url = ''
  let nest: NestFastifyApplication
  const errors: string[] = []

  before(async () => {
    class OrdersController {
      create(body: { qty: number }, reply: Reply) {
        count += 1
        reply.status(201).header('Location', `/orders/${40 + count}`)
        return { id: 40 + count, qty: body.qty }
      }

      pay() {
        count += 1
        return { paid: true }
      }

      raw(reply: Reply) {
        count += 1
        reply.status(201).type('text/plain').send(`raw ${count}`)
      }

      async upload(req: MultipartRequest) {
        count += 1
        const bytes = (await (await req.file())?.toBuffer()) ?? Buffer.alloc(0)
        return { size: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') }
      }
    }
    Controller()(OrdersController)
    route(OrdersController, 'create', Post('orders'))
    params(OrdersController, 'create', Body(), Res({ passthrough: true }))
    route(OrdersController, 'pay', Post('payments'), Idempotent())
    route(OrdersController, 'raw', Post('raw'))
    params(OrdersController, 'raw', Res())
    route(OrdersController, 'upload', Post('upload'))
    params(OrdersController, 'upload', Req())

    class AppModule {}
    Module({
      imports: [IdempotencyModule.forRoot({ store: new MemoryStore(), onEvent: () => undefined })],
      controllers: [OrdersController],
    })(AppModule)

    const keep = (message: unknown) => void errors.push(String(message))
    const logger: LoggerService = { log() {}, warn() {}, error: keep }
    nest = await NestFactory.create<NestFastifyApplication>(AppModule, new FastifyAdapter(), {
      logger,
      rawBody: true,
    })
    await nest.register(multipart)
    await nest.listen(0, '127.0.0.1')
    url = (await nest.getUrl()).replace('[::1]', '127.0.0.1')
  })
  after(() => nest.close())

  const post = (path: string, body: BodyInit = '{"qty":1}', type = 'application/json') =>
    fetch(`${url}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': type, 'Idempotency-Key': KEY },
      body,
    })

  test('a retry gets the saved response, and another body gets 422', async () => {
    count = 0
    const first = await post('/orders')
    assert.equal(first.status, 201)
    const body = await first.text()
    const retry = await post('/orders')
    assert.equal(retry.status, 201)
    assert.equal(retry.headers.get('idempotent-replayed'), 'true')
    assert.equal(retry.headers.get('location'), '/orders/41')
    assert.equal(retry.headers.get('content-type'), first.headers.get('content-type'))
    assert.equal(await retry.text(), body)
    assert.equal((await post('/orders', '{"qty":2}')).status, 422)
    assert.equal(count, 1)
  })

  test('@Idempotent() refuses a request with no key', async () => {
    const response = await fetch(`${url}/payments`, { method: 'POST' })
    assert.equal(response.status, 400)
    assert.match(((await response.json()) as { type: string }).type, /#missing-key$/)
  })

  test('a route that writes the reply with @Res() gets the replay too', async () => {
    count = 0
    assert.equal(await (await post('/raw')).text(), 'raw 1')
    const retry = await post('/raw')
    assert.equal(retry.headers.get('idempotent-replayed'), 'true')
    assert.equal(retry.headers.get('content-type'), 'text/plain')
    assert.equal(await retry.text(), 'raw 1')
    assert.equal(count, 1)
  })

  test('@fastify/multipart gets the whole file, and a new boundary is a replay', async () => {
    count = 0
    const bytes = new Uint8Array(300_000).map((_, i) => i % 251)
    const send = () => {
      const form = new FormData()
      form.set('file', new Blob([bytes]), 'table.bin')
      return fetch(`${url}/upload`, {
        method: 'POST',
        headers: { 'Idempotency-Key': KEY },
        body: form,
      })
    }
    assert.deepEqual(await (await send()).json(), {
      size: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    })
    assert.equal((await send()).headers.get('idempotent-replayed'), 'true')
    assert.equal(count, 1)
  })

  test('a text body, which Fastify parses and Nest does not keep, gets a 500 that says why', async () => {
    count = 0
    errors.length = 0
    assert.equal((await post('/orders', 'hello', 'text/plain')).status, 500)
    assert.equal(count, 0)
    assert.ok(
      errors.some(line => line.includes('JSON and form bodies only')),
      errors.join('\n'),
    )
  })
})
