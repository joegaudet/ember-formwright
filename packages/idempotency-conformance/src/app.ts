// The conformance app contract, as a Fetch API handler. The Node hosts use it as is. The apps
// of the other languages do the same work (see the Idempotency Protocol page, FR-10).
import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'

/** The name of an option set of a conformance app. The runner sets it in `FW_IDEM_PROFILE`. */
export type Profile = 'default' | 'custom'

/** The profiles, in the order that the runner starts them. */
export const PROFILES: readonly Profile[] = ['default', 'custom']

/** The middleware options of one profile. Each time is in milliseconds. */
export interface ConformanceOptions {
  /** The methods to protect. */
  readonly methods?: readonly string[]
  /** `true`, or the paths that need a key. */
  readonly required: boolean | readonly string[]
  /** How long a completed record stays. */
  readonly ttl?: number
  /** How long an in-flight record stays. */
  readonly lockTimeout?: number
  /** Save a 5xx response too. */
  readonly saveServerErrors?: boolean
  /** A bigger request body passes with no protection. */
  readonly maxBodyBytes?: number
  /** A bigger response is replayed with an empty body. */
  readonly maxResponseBytes?: number
  /** More response headers to keep. */
  readonly saveHeaders?: readonly string[]
}

/**
 * The options of each profile. `default` keeps each default and requires a key on
 * `/required` only. `custom` changes each option.
 */
export const PROFILE_OPTIONS: Readonly<Record<Profile, ConformanceOptions>> = {
  default: { required: ['/required'] },
  custom: {
    methods: ['POST', 'PATCH', 'PUT'],
    required: true,
    ttl: 2_000,
    lockTimeout: 2_000,
    saveServerErrors: true,
    maxBodyBytes: 2_048,
    maxResponseBytes: 1_024,
    saveHeaders: ['X-Saved'],
  },
}

/**
 * The profile from `FW_IDEM_PROFILE`.
 *
 * @param value - The value of the variable.
 * @returns The profile. The default is `default`.
 */
export function profileFrom(value: string | undefined): Profile {
  if (value === undefined || value === '' || value === 'default') return 'default'
  if (value === 'custom') return 'custom'
  throw new Error(`FW_IDEM_PROFILE must be default or custom, not ${value}`)
}

/**
 * The scope hook of each conformance app: the `X-User` header is the user.
 *
 * @param request - The request.
 * @returns The value of `X-User`, or `undefined`.
 */
export function userOf(request: Request): string | undefined {
  return request.headers.get('x-user') ?? undefined
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

/**
 * The handler of a conformance app. It counts each call for each path, and answers as the
 * `X-Respond-*` request headers ask:
 *
 * - `GET /_conformance/health`: 200 `ok`.
 * - `GET /_conformance/count?path=<path>`: `{"count": n}`, the calls of the handler for the path.
 * - Each other request: count the call, read the body, wait `X-Respond-Delay` ms, throw for
 *   `X-Respond-Throw`, then answer `X-Respond-Status` (default 201) with a JSON body, and a
 *   padding of `X-Respond-Size` characters.
 *
 * @returns A Fetch API handler with its own counts.
 */
export function conformanceHandler(): (request: Request) => Promise<Response> {
  const counts = new Map<string, number>()
  return async request => {
    const url = new URL(request.url)
    if (url.pathname === '/_conformance/health') return new Response('ok')
    if (url.pathname === '/_conformance/count') {
      const path = url.searchParams.get('path') ?? ''
      return Response.json({ count: counts.get(path) ?? 0 })
    }
    const count = (counts.get(url.pathname) ?? 0) + 1
    counts.set(url.pathname, count)
    const body = new Uint8Array(await request.arrayBuffer())
    const delay = Number(request.headers.get('x-respond-delay') ?? 0)
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay))
    if (request.headers.get('x-respond-throw')) throw new Error('X-Respond-Throw')
    const status = Number(request.headers.get('x-respond-status') ?? 201)
    const size = Number(request.headers.get('x-respond-size') ?? 0)
    const headers = new Headers({
      'Content-Type': 'application/json',
      Location: `${url.pathname}/${count}`,
      ETag: `"${count}"`,
      'X-Saved': String(count),
      'X-Request-Id': String(count),
    })
    headers.append('Set-Cookie', `session=${count}`)
    const json = {
      count,
      method: request.method,
      path: url.pathname,
      bodySha256: await sha256Hex(body),
      bodyBytes: body.byteLength,
      padding: 'x'.repeat(size),
    }
    return new Response(JSON.stringify(json), { status, headers })
  }
}

/** A server from {@link serveFetch}. */
export interface Served {
  /** The port that the server listens on. */
  readonly port: number
  /** The base URL, for example `http://127.0.0.1:4301`. */
  readonly url: string
  /** Stops the server. */
  close(): Promise<void>
}

/**
 * A Fetch API `Request` from a Node.js request, for an app on a Node.js framework that calls
 * {@link conformanceHandler}.
 *
 * @param req - The request.
 * @param body - The raw body, when a body parser of the framework read the stream. The default
 *   is the stream of the request.
 * @returns The request.
 */
export function fetchRequest(req: IncomingMessage, body?: Uint8Array): Request {
  const headers = new Headers()
  for (const [name, value] of Object.entries(req.headers)) {
    if (Array.isArray(value)) for (const one of value) headers.append(name, one)
    else if (value !== undefined) headers.set(name, value)
  }
  const method = req.method ?? 'GET'
  const hasBody = method !== 'GET' && method !== 'HEAD'
  const stream = body === undefined ? (Readable.toWeb(req) as ReadableStream) : body
  return new Request(`http://${req.headers.host ?? '127.0.0.1'}${req.url ?? '/'}`, {
    method,
    headers,
    ...(hasBody ? { body: stream, duplex: 'half' } : {}),
  } as RequestInit)
}

/**
 * Writes a Fetch API `Response` to a Node.js response, with each `Set-Cookie` header.
 *
 * @param res - The Node.js response.
 * @param response - The response of {@link conformanceHandler}.
 */
export async function sendResponse(res: ServerResponse, response: Response): Promise<void> {
  const headers: Record<string, string | string[]> = {}
  for (const [name, value] of response.headers) if (name !== 'set-cookie') headers[name] = value
  const cookies = response.headers.getSetCookie()
  if (cookies.length > 0) headers['set-cookie'] = cookies
  res.writeHead(response.status, headers)
  res.end(Buffer.from(await response.arrayBuffer()))
}

/**
 * Serves a Fetch API handler on Node, as `next start`, `@hono/node-server` and the other
 * hosts do. An exception of the handler becomes a 500.
 *
 * @param handler - The handler.
 * @param port - The port. 0 picks a free port.
 * @returns The server.
 */
export function serveFetch(
  handler: (request: Request) => Response | Promise<Response>,
  port: number,
): Promise<Served> {
  let actual = port
  const server = createServer(async (req, res) => {
    let response: Response
    try {
      response = await handler(fetchRequest(req))
    } catch {
      response = new Response('Internal Server Error', { status: 500 })
    }
    await sendResponse(res, response)
  })
  return new Promise(resolve => {
    server.listen(port, '127.0.0.1', () => {
      actual = (server.address() as AddressInfo).port
      resolve({
        port: actual,
        url: `http://127.0.0.1:${actual}`,
        close: () =>
          new Promise<void>(done => {
            server.closeAllConnections()
            server.close(() => done())
          }),
      })
    })
  })
}
