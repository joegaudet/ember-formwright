import { IdempotencyEngine } from './engine.ts'
import type { EngineOptions } from './engine.ts'
import { IDEMPOTENCY_HEADER } from './key.ts'
import { defaultScope } from './scope.ts'
import type { SavedResponse } from './store.ts'

/** The options of {@link withIdempotency}. */
export interface FetchIdempotencyOptions extends EngineOptions {
  /**
   * The principal of a request, for example the id of the user. With no value, the scope is a
   * hash of the `Authorization` header, else `anonymous`.
   */
  readonly scope?: (
    request: Request,
  ) => string | null | undefined | Promise<string | null | undefined>
}

const NO_BODY = new Set([101, 103, 204, 205, 304])

/**
 * A Fetch API `Response` from a saved response.
 *
 * @param saved - The status, the headers and the body.
 * @returns A new `Response`.
 */
export function toResponse(saved: SavedResponse): Response {
  const headers = new Headers()
  for (const [name, value] of saved.headers) headers.append(name, value)
  const body = NO_BODY.has(saved.status) || saved.body.byteLength === 0 ? null : saved.body
  return new Response(body as BodyInit | null, { status: saved.status, headers })
}

/**
 * Runs one Fetch API request through an engine. The Hono and Next.js middlewares use it.
 *
 * @param engine - The engine.
 * @param request - The request. The handler can still read its body.
 * @param scope - The principal of the request, or `undefined`.
 * @param next - Runs the handler.
 * @returns The response of the handler, a replay, or a problem.
 */
export async function handleFetch(
  engine: IdempotencyEngine,
  request: Request,
  scope: (request: Request) => string | null | undefined | Promise<string | null | undefined>,
  next: () => Promise<Response>,
): Promise<Response> {
  const url = new URL(request.url)
  const length = request.headers.get('content-length')
  const begin = await engine.begin({
    method: request.method,
    path: url.pathname,
    target: `${url.pathname}${url.search}`,
    key: request.headers.get(IDEMPOTENCY_HEADER),
    contentType: request.headers.get('content-type'),
    contentLength: length === null ? null : Number(length),
    scope: async () => defaultScope(await scope(request), request.headers.get('authorization')),
    body: async () => new Uint8Array(await request.clone().arrayBuffer()),
  })
  if (begin.action === 'pass') return next()
  if (begin.action === 'respond') return toResponse(begin.response)

  let response: Response
  try {
    response = await next()
  } catch (error) {
    await engine.abort(begin.ticket)
    throw error
  }
  const body = new Uint8Array(await response.arrayBuffer())
  await engine.finish(begin.ticket, {
    status: response.status,
    headers: [...response.headers],
    body,
  })
  return new Response(NO_BODY.has(response.status) ? null : (body as BodyInit), {
    status: response.status,
    statusText: response.statusText,
    headers: response.headers,
  })
}

/**
 * Wraps a Fetch API handler, for example the `fetch` of Bun, Deno or a Worker, so that each
 * POST and PATCH with an `Idempotency-Key` runs one time.
 *
 * @example
 * ```ts
 * export default { fetch: withIdempotency(app.fetch, { store: new MemoryStore() }) }
 * ```
 *
 * @param handler - The handler. Its other arguments pass through.
 * @param options - The store and the options.
 * @returns The wrapped handler.
 */
export function withIdempotency<A extends unknown[]>(
  handler: (request: Request, ...rest: A) => Response | Promise<Response>,
  options: FetchIdempotencyOptions,
): (request: Request, ...rest: A) => Promise<Response> {
  const engine = new IdempotencyEngine(options)
  const scope = options.scope ?? (() => undefined)
  return (request, ...rest) =>
    handleFetch(engine, request, scope, async () => handler(request, ...rest))
}
