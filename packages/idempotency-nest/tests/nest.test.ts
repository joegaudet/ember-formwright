// The NestJS module, on a real Nest app on the Express platform: Nest 12 in the newest lane, Nest
// 11 in the previous lane (protocol/support.json). Node.js strips the types of this file but does
// not run decorators, so the tests call each decorator as a function.
import { describe, test, after } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { Readable } from 'node:stream'
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Module,
  Post,
  Req,
  Res,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common'
import type { ExecutionContext, INestApplication, LoggerService } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { FileInterceptor } from '@nestjs/platform-express'
import type { Request, Response } from 'express'
import { MemoryStore } from '@ember-formwright/idempotency'
import { IdempotencyModule, Idempotent } from '../src/index.ts'
import type { NestIdempotencyOptions } from '../src/index.ts'

const KEY = '"8e03978e-40d5-43e8-bc93-6894a57f9324"'
const apps: INestApplication[] = []
after(async () => {
  for (const app of apps) await app.close()
})

/** Applies method decorators to a method, as `@Post()` above the method does. */
function route(target: { prototype: object }, key: string, ...decorators: MethodDecorator[]) {
  const descriptor = Object.getOwnPropertyDescriptor(target.prototype, key) as PropertyDescriptor
  for (const decorator of decorators.reverse()) decorator(target.prototype, key, descriptor)
}

/** Applies parameter decorators to a method, in the order of the parameters. */
function params(target: { prototype: object }, key: string, ...decorators: ParameterDecorator[]) {
  decorators.forEach((decorator, index) => decorator(target.prototype, key, index))
}

/** A logger that keeps each line, for `NestFactory.create`. */
function lines(): LoggerService & { readonly lines: string[] } {
  const kept: string[] = []
  const keep = (message: unknown, ...rest: unknown[]) => {
    kept.push(
      [message, ...rest].map(part => (part instanceof Error ? part.stack : String(part))).join(' '),
    )
  }
  return {
    lines: kept,
    log: keep,
    error: keep,
    warn: keep,
    debug: keep,
    verbose: keep,
    fatal: keep,
  }
}

interface AppOptions {
  readonly options?: Partial<NestIdempotencyOptions<Request>>
  readonly rawBody?: boolean
  readonly logger?: LoggerService | false
}

/** An app with the module and one controller: POST /orders, POST /payments with `@Idempotent()`. */
async function app({ options = {}, rawBody = true, logger = false }: AppOptions = {}) {
  let count = 0
  const header = (req: Request, name: string) => req.get(name)

  class OrdersController {
    async create(body: { qty: number }, req: Request, res: Response) {
      count += 1
      const delay = Number(header(req, 'x-delay') ?? 0)
      if (delay) await new Promise(resolve => setTimeout(resolve, delay))
      const thrown = header(req, 'x-throw')
      if (thrown === 'http') throw new BadRequestException('bad')
      if (thrown) throw new Error('boom')
      res.status(Number(header(req, 'x-status') ?? 201))
      res.setHeader('Location', `/orders/${40 + count}`)
      res.setHeader('X-Request-Id', String(count))
      res.cookie('session', String(count))
      return {
        id: 40 + count,
        qty: body.qty,
        padding: 'x'.repeat(Number(header(req, 'x-size') ?? 0)),
      }
    }

    pay() {
      count += 1
      return { paid: true }
    }

    csv(res: Response) {
      count += 1
      res.status(201)
      return new StreamableFile(Readable.from(['id,qty\n', '41,1\n']), { type: 'text/csv' })
    }

    list() {
      return 'ok'
    }

    raw(res: Response) {
      count += 1
      res.status(201).type('text/plain').send(`raw ${count}`)
    }
  }
  Controller()(OrdersController)
  // As Passport does: a guard sets the user before the interceptors.
  UseGuards({
    canActivate(context: ExecutionContext) {
      const req = context.switchToHttp().getRequest<Request>()
      const user = req.get('x-user')
      if (user) Object.assign(req, { user: { id: user } })
      return true
    },
  })(OrdersController)
  route(OrdersController, 'create', Post('orders'))
  params(OrdersController, 'create', Body(), Req(), Res({ passthrough: true }))
  route(OrdersController, 'pay', Post('payments'), Idempotent())
  route(OrdersController, 'csv', Post('exports'))
  params(OrdersController, 'csv', Res({ passthrough: true }))
  route(OrdersController, 'list', Get('orders'))
  route(OrdersController, 'raw', Post('raw'))
  params(OrdersController, 'raw', Res())

  class AppModule {}
  Module({
    imports: [
      IdempotencyModule.forRoot({ store: new MemoryStore(), onEvent: () => undefined, ...options }),
    ],
    controllers: [OrdersController],
  })(AppModule)

  const nest = await NestFactory.create(AppModule, { logger, rawBody })
  apps.push(nest)
  await nest.listen(0, '127.0.0.1')
  const url = (await nest.getUrl()).replace('[::1]', '127.0.0.1')
  return {
    url,
    get count() {
      return count
    },
    post: (init: { path?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
      fetch(`${url}${init.path ?? '/orders'}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Idempotency-Key': KEY, ...init.headers },
        body: JSON.stringify(init.body ?? { qty: 1 }),
      }),
  }
}

describe('IdempotencyModule for NestJS', () => {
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

  test('@Idempotent() requires a key: no key and a key out of the format get 400', async () => {
    const a = await app()
    const missing = await a.post({ path: '/payments', headers: { 'Idempotency-Key': '' } })
    assert.equal(missing.status, 400)
    assert.match(((await missing.json()) as { type: string }).type, /#missing-key$/)
    const invalid = await a.post({ path: '/payments', headers: { 'Idempotency-Key': '"abc"' } })
    assert.equal(invalid.status, 400)
    assert.match(((await invalid.json()) as { type: string }).type, /#invalid-key$/)
    assert.equal(a.count, 0)
    // A route with no decorator does not require a key.
    assert.equal((await a.post({ headers: { 'Idempotency-Key': '' } })).status, 201)
    assert.equal(a.count, 1)
  })

  test('the required option also requires a key', async () => {
    const a = await app({ options: { required: ['/orders'] } })
    assert.equal((await a.post({ headers: { 'Idempotency-Key': '' } })).status, 400)
    assert.equal(a.count, 0)
  })

  test('a 5xx of the handler releases the key', async () => {
    const a = await app()
    assert.equal((await a.post({ headers: { 'X-Status': '503' } })).status, 503)
    assert.equal((await a.post()).status, 201)
    assert.equal(a.count, 2)
  })

  test('an exception of the handler releases the key, and goes on to the exception filter', async () => {
    const a = await app()
    assert.equal((await a.post({ headers: { 'X-Throw': 'error' } })).status, 500)
    const retry = await a.post()
    assert.equal(retry.status, 201)
    assert.equal(retry.headers.get('idempotent-replayed'), null)
    assert.equal(a.count, 2)
  })

  test('an HttpException releases the key too', async () => {
    const a = await app()
    assert.equal((await a.post({ headers: { 'X-Throw': 'http' } })).status, 400)
    assert.equal((await a.post()).status, 201)
    assert.equal(a.count, 2)
  })

  test('the default scope is req.user from a guard, so two users with one key get two records', async () => {
    const a = await app()
    await a.post({ headers: { 'X-User': 'ada' } })
    await a.post({ headers: { 'X-User': 'grace' } })
    const replay = await a.post({ headers: { 'X-User': 'ada' } })
    assert.equal(replay.headers.get('idempotent-replayed'), 'true')
    assert.equal(a.count, 2)
  })

  test('the scope hook gets the request', async () => {
    const a = await app({ options: { scope: req => req.get('x-tenant') } })
    await a.post({ headers: { 'X-Tenant': 'a' } })
    await a.post({ headers: { 'X-Tenant': 'b' } })
    assert.equal(a.count, 2)
  })

  test('saveHeaders keeps more headers, and the replay has the saved status', async () => {
    const a = await app({ options: { saveHeaders: ['X-Request-Id'] } })
    await a.post({ headers: { 'X-Status': '202' } })
    const retry = await a.post()
    assert.equal(retry.status, 202)
    assert.equal(retry.headers.get('x-request-id'), '1')
  })

  test('a response over maxResponseBytes replays its status and headers with an empty body', async () => {
    const a = await app({ options: { maxResponseBytes: 100 } })
    const first = await a.post({ headers: { 'X-Size': '500' } })
    assert.ok((await first.text()).length > 500)
    const retry = await a.post()
    assert.equal(retry.status, 201)
    assert.equal(retry.headers.get('location'), '/orders/41')
    assert.equal(await retry.text(), '')
  })

  test('a StreamableFile is saved as it goes out', async () => {
    const a = await app()
    const first = await a.post({ path: '/exports' })
    assert.equal(first.headers.get('content-type'), 'text/csv')
    assert.equal(await first.text(), 'id,qty\n41,1\n')
    const retry = await a.post({ path: '/exports' })
    assert.equal(retry.status, 201)
    assert.equal(retry.headers.get('idempotent-replayed'), 'true')
    assert.equal(retry.headers.get('content-type'), first.headers.get('content-type'))
    assert.equal(await retry.text(), 'id,qty\n41,1\n')
    assert.equal(a.count, 1)
  })

  test('a route that writes the response with @Res() gets the replay too', async () => {
    const a = await app()
    const first = await a.post({ path: '/raw' })
    assert.equal(await first.text(), 'raw 1')
    const retry = await fetch(`${a.url}/raw`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': KEY },
      body: JSON.stringify({ qty: 1 }),
      signal: AbortSignal.timeout(2_000),
    })
    assert.equal(retry.status, 201)
    assert.equal(retry.headers.get('idempotent-replayed'), 'true')
    assert.equal(retry.headers.get('content-type'), first.headers.get('content-type'))
    assert.equal(await retry.text(), 'raw 1')
    assert.equal(a.count, 1)
  })

  test('FileInterceptor gets the whole file, and a new boundary is a replay', async () => {
    let count = 0
    class UploadController {
      upload(file: { buffer: Buffer }, body: { note: string }) {
        count += 1
        return {
          note: body.note,
          size: file.buffer.byteLength,
          sha256: createHash('sha256').update(file.buffer).digest('hex'),
        }
      }
    }
    Controller()(UploadController)
    route(UploadController, 'upload', Post('upload'), UseInterceptors(FileInterceptor('file')))
    params(UploadController, 'upload', UploadedFile(), Body())
    class UploadModule {}
    Module({
      imports: [IdempotencyModule.forRoot({ store: new MemoryStore() })],
      controllers: [UploadController],
    })(UploadModule)
    const nest = await NestFactory.create(UploadModule, { logger: false, rawBody: true })
    apps.push(nest)
    await nest.listen(0, '127.0.0.1')
    const url = (await nest.getUrl()).replace('[::1]', '127.0.0.1')
    const bytes = new Uint8Array(300_000).map((_, i) => i % 251)
    const send = () => {
      const form = new FormData()
      form.set('note', 'oak')
      form.set('file', new Blob([bytes]), 'table.bin')
      return fetch(`${url}/upload`, {
        method: 'POST',
        headers: { 'Idempotency-Key': KEY },
        body: form,
      })
    }
    assert.deepEqual(await (await send()).json(), {
      note: 'oak',
      size: bytes.byteLength,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    })
    assert.equal((await send()).headers.get('idempotent-replayed'), 'true')
    assert.equal(count, 1)
  })

  test('with no rawBody option, a parsed body fails with a 500 that says what to do', async () => {
    const logger = lines()
    const a = await app({ rawBody: false, logger })
    assert.equal((await a.post()).status, 500)
    assert.equal(a.count, 0)
    assert.ok(
      logger.lines.some(line => line.includes('rawBody: true')),
      logger.lines.join('\n'),
    )
  })

  test('with no onEvent, the events go to the Nest logger', async () => {
    const logger = lines()
    const a = await app({ logger, options: { onEvent: undefined } })
    await a.post()
    assert.ok(
      logger.lines.some(line => /^\[idempotency\] claimed POST \/orders /.test(line)),
      logger.lines.join('\n'),
    )
    assert.ok(
      logger.lines.some(line => /^\[idempotency\] saved POST \/orders /.test(line)),
      logger.lines.join('\n'),
    )
  })

  test('a GET passes', async () => {
    const a = await app()
    assert.equal(
      await (await fetch(`${a.url}/orders`, { headers: { 'Idempotency-Key': KEY } })).text(),
      'ok',
    )
  })
})
