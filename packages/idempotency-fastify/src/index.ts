import { Readable, Transform, pipeline } from 'node:stream'
import is from '@sindresorhus/is'
import type {
  FastifyPluginAsync,
  FastifyReply,
  FastifyRequest,
  preHandlerAsyncHookHandler,
  preParsingAsyncHookHandler,
} from 'fastify'
import {
  IdempotencyEngine,
  defaultScope,
  logEvents,
  readNodeBody,
  userId,
} from '@ember-formwright/idempotency'
import type { EngineOptions, SavedResponse, Ticket } from '@ember-formwright/idempotency'

/** The options of the {@link idempotency} plugin. */
export interface FastifyIdempotencyOptions extends EngineOptions {
  /**
   * The principal of a request, for example `request => request.session.userId`. With no hook,
   * the principal is the id of `request.user`. With no principal, the scope is a hash of the
   * `Authorization` header, else `anonymous`.
   */
  readonly scope?: (
    request: FastifyRequest,
  ) => string | null | undefined | Promise<string | null | undefined>
}

/** The state of a request that has a claim. */
interface Claim {
  readonly ticket: Ticket
  /** `true` after an error went to the error handler. */
  failed: boolean
  /** `true` after the claim is saved or released. */
  settled: boolean
}

type Headers = Array<[string, string]>

const one = (value: string | readonly string[] | undefined) =>
  Array.isArray(value) ? value.join(', ') : (value as string | undefined)

const report = (error: unknown) => console.error('[idempotency] The store failed.', error)

/**
 * A Fastify plugin that runs each POST and PATCH with an `Idempotency-Key` one time. Register
 * it with `await` before the routes, and before `@fastify/compress`. It adds its hooks to each
 * route that comes after it, also in child plugins.
 *
 * - `preParsing` (last of the route): reads the raw body, then gives it to the body parser.
 * - `preHandler` (last of the route, so after the hooks that set `request.user`): claims the
 *   key, or sends the saved response.
 * - `onSend`: saves the response as the handler gives it, before the response goes out.
 * - `onError`: an exception of the handler releases the key.
 *
 * @example
 * ```ts
 * await app.register(idempotency, { store: new MemoryStore(), required: ['/payments'] })
 * app.post('/payments', handler)
 * ```
 */
const plugin: FastifyPluginAsync<FastifyIdempotencyOptions> = async (fastify, options) => {
  const engine = new IdempotencyEngine({
    ...options,
    onEvent: options.onEvent ?? logEvents(fastify.log),
  })
  const scope =
    options.scope ?? ((request: FastifyRequest) => userId((request as { user?: unknown }).user))
  const bodies = new WeakMap<FastifyRequest, Uint8Array>()
  const claims = new WeakMap<FastifyRequest, Claim>()

  const settle = (claim: Claim, work: () => Promise<void>) => {
    if (claim.settled) return Promise.resolve()
    claim.settled = true
    return work().catch(report)
  }

  const preParsing: preParsingAsyncHookHandler = async (request, _reply, payload) => {
    if (!engine.protects(request.method) || request.headers['idempotency-key'] === undefined) {
      return payload
    }
    // The engine lets a body over the limit pass, so it does not need the bytes.
    if (Number(one(request.headers['content-length']) ?? 0) > engine.maxBodyBytes) return payload
    if (payload === request.raw) {
      bodies.set(request, await readNodeBody(request.raw, engine.maxBodyBytes))
      return payload
    }
    // An earlier hook gave a new stream, for example to decompress the body.
    const read = await readStream(payload, engine.maxBodyBytes)
    bodies.set(request, read.bytes)
    return read.payload
  }

  const preHandler: preHandlerAsyncHookHandler = async (request, reply) => {
    const target = request.url
    const query = target.indexOf('?')
    const length = one(request.headers['content-length'])
    const begin = await engine.begin({
      method: request.method,
      path: query < 0 ? target : target.slice(0, query),
      target,
      key: one(request.headers['idempotency-key']),
      contentType: one(request.headers['content-type']),
      contentLength: length === undefined ? null : Number(length),
      scope: async () => defaultScope(await scope(request), one(request.headers.authorization)),
      body: async () => bodies.get(request) ?? new Uint8Array(0),
    })
    if (begin.action === 'pass') return
    if (begin.action === 'respond') return send(reply, begin.response)
    const claim: Claim = { ticket: begin.ticket, failed: false, settled: false }
    claims.set(request, claim)
    // A hijacked reply or a lost connection has no onSend. Then the key goes back.
    reply.raw.once('close', () => void settle(claim, () => engine.abort(claim.ticket)))
  }

  fastify.addHook('onRoute', route => {
    route.preParsing = [...list(route.preParsing), preParsing]
    route.preHandler = [...list(route.preHandler), preHandler]
  })

  fastify.addHook('onError', async request => {
    const claim = claims.get(request)
    if (claim) claim.failed = true
  })

  fastify.addHook('onSend', async (request, reply, payload: unknown) => {
    const claim = claims.get(request)
    if (claim === undefined || claim.settled) return payload
    if (claim.failed) {
      await settle(claim, () => engine.abort(claim.ticket))
      return payload
    }
    const save = (status: number, headers: Headers) => (bytes: Uint8Array | null) =>
      settle(claim, () =>
        bytes === null
          ? engine.abort(claim.ticket)
          : engine.finish(claim.ticket, { status, headers, body: bytes }),
      )
    const limit = engine.maxResponseBytes
    if (payload instanceof Response) {
      // Fastify sends the status and the headers of the Response.
      const done = save(payload.status, overlay(headersOf(reply.getHeaders()), payload.headers))
      if (payload.body === null) {
        await done(new Uint8Array(0))
        return payload
      }
      const body = capture(Readable.fromWeb(payload.body as never), limit, done)
      return new Response(Readable.toWeb(body) as ReadableStream, {
        status: payload.status,
        statusText: payload.statusText,
        headers: payload.headers,
      })
    }
    const done = save(reply.statusCode, headersOf(reply.getHeaders()))
    if (payload instanceof ReadableStream)
      return capture(Readable.fromWeb(payload as never), limit, done)
    if (is.nodeStream(payload)) return capture(payload as Readable, limit, done)
    if (payload === null || payload === undefined) await done(new Uint8Array(0))
    else if (is.string(payload)) await done(Buffer.from(payload))
    else if (payload instanceof Uint8Array) await done(payload)
    // Fastify serializes each other payload before onSend, so this does not occur.
    else await done(null)
    return payload
  })
}

/**
 * The plugin, for `app.register(idempotency, options)`. It is not encapsulated, so its hooks
 * apply in the context that registers it. It works on Fastify 4 and 5.
 */
export const idempotency: FastifyPluginAsync<FastifyIdempotencyOptions> = Object.assign(plugin, {
  [Symbol.for('skip-override')]: true,
  [Symbol.for('fastify.display-name')]: '@ember-formwright/idempotency-fastify',
  // Fastify refuses the plugin on a version out of this range. Keep it the same as the peer range.
  [Symbol.for('plugin-meta')]: {
    name: '@ember-formwright/idempotency-fastify',
    fastify: '4.x || 5.x',
  },
})

/** The hooks of a route option, as a list. */
function list<T>(hooks: T | T[] | undefined): T[] {
  if (hooks === undefined) return []
  return Array.isArray(hooks) ? hooks : [hooks]
}

function send(reply: FastifyReply, saved: SavedResponse): FastifyReply {
  reply.code(saved.status)
  const grouped = new Map<string, string[]>()
  for (const [name, value] of saved.headers)
    grouped.set(name, [...(grouped.get(name) ?? []), value])
  for (const [name, values] of grouped) reply.header(name, values.length === 1 ? values[0] : values)
  const { body } = saved
  return reply.send(
    body.byteLength === 0 ? undefined : Buffer.from(body.buffer, body.byteOffset, body.byteLength),
  )
}

function headersOf(headers: Record<string, unknown>): Headers {
  const pairs: Headers = []
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined) continue
    for (const one of Array.isArray(value) ? value : [value]) pairs.push([name, String(one)])
  }
  return pairs
}

/** The headers with each header of `extra` in place of the headers of the same name. */
function overlay(headers: Headers, extra: globalThis.Headers): Headers {
  const names = new Set([...extra.keys()])
  return [...headers.filter(([name]) => !names.has(name)), ...extra]
}

/**
 * Reads up to `limit` + 1 bytes of a stream. The new stream gives the same bytes, then the rest
 * of the stream, and the encoded length that the body parser compares with `Content-Length`.
 */
async function readStream(
  payload: Readable,
  limit: number,
): Promise<{ bytes: Uint8Array; payload: Readable }> {
  const iterator = payload[Symbol.asyncIterator]() as AsyncIterator<Buffer>
  const chunks: Buffer[] = []
  let size = 0
  let ended = false
  while (size <= limit) {
    const next = await iterator.next()
    if (next.done) {
      ended = true
      break
    }
    chunks.push(next.value)
    size += next.value.byteLength
  }
  const bytes = Buffer.concat(chunks)
  async function* given() {
    if (bytes.byteLength > 0) yield bytes
    if (ended) return
    for (let next = await iterator.next(); !next.done; next = await iterator.next())
      yield next.value
  }
  const stream = Readable.from(given(), { objectMode: false })
  Object.defineProperty(stream, 'receivedEncodedLength', {
    get: () => (payload as { receivedEncodedLength?: number }).receivedEncodedLength,
  })
  return { bytes, payload: stream }
}

/**
 * A stream that gives each chunk of `source` and keeps up to `limit` + 1 bytes. At the end it
 * waits for `done` with the bytes, so the record is complete before the response ends. An
 * error of `source` calls `done` with `null`.
 */
function capture(
  source: Readable,
  limit: number,
  done: (bytes: Uint8Array | null) => Promise<unknown>,
): Readable {
  const chunks: Buffer[] = []
  let size = 0
  const pass = new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      if (size <= limit) chunks.push(Buffer.from(chunk.subarray(0, limit + 1 - size)))
      size += chunk.byteLength
      callback(null, chunk)
    },
    flush(callback) {
      void done(Buffer.concat(chunks)).then(() => callback())
    },
  })
  source.once('error', () => void done(null))
  pipeline(source, pass, () => undefined)
  return pass
}

export { MemoryStore } from '@ember-formwright/idempotency'
export type { IdempotencyStore } from '@ember-formwright/idempotency'
