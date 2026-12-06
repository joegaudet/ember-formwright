// The conformance suite: each case sends HTTP requests to a conformance app and compares each
// answer with the Idempotency Protocol. The numbers in the names are the requirements of the
// plan (FR-n) and of the protocol page (protocol FR-n).
import assert from 'node:assert/strict'
import { PROBLEMS, REPLAYED_HEADER } from '@ember-formwright/idempotency'
import type { ProblemName } from '@ember-formwright/idempotency'
import type { Profile } from './app.ts'

/** One request of a case. */
export interface Send {
  /** The method. The default is `POST`. */
  readonly method?: string
  /** The target: a path from {@link CaseContext.path}, with a query string if the case needs one. */
  readonly path: string
  /** The key, sent as a Structured Field string. `null` sends no header. The default is the key of the context. */
  readonly key?: string | null
  /** The raw header value, sent as is. It wins over `key`. */
  readonly rawKey?: string
  /** The body. The default is a JSON order. */
  readonly body?: string | Uint8Array
  /** The content type. The default is `application/json`. */
  readonly contentType?: string
  /** More request headers, for example `X-Respond-Status`. */
  readonly headers?: Readonly<Record<string, string>>
}

/** The answer to one request. */
export interface Answer {
  /** The status. */
  readonly status: number
  /** The headers. */
  readonly headers: Headers
  /** The body as text. */
  readonly text: string
  /** The body as bytes. */
  readonly bytes: Uint8Array
}

/** What a case gets: a client for one conformance app, with its own default key. */
export interface CaseContext {
  /** The base URL of the app. */
  readonly url: string
  /** A new path under `/c/`, so that each case has its own counts and records. */
  path(label: string): string
  /** A new random key, 36 characters. */
  key(): string
  /** Sends one request. */
  send(request: Send): Promise<Answer>
  /** The calls of the handler for a path. */
  count(path: string): Promise<number>
  /** Waits. */
  sleep(ms: number): Promise<void>
  /** Waits until each request that the case sent has an answer or an error. */
  settle(): Promise<void>
}

/** One case of the suite. */
export interface ConformanceCase {
  /** The name in the output. */
  readonly name: string
  /** The profile that the app must run. */
  readonly profile: Profile
  /** Runs the case. It throws an `AssertionError` on a failure. */
  run(t: CaseContext): Promise<void>
}

const ORDER = '{"sku":"TBL-OAK-180","qty":1}'
const encoder = new TextEncoder()

/**
 * Makes the client of one app.
 *
 * @param url - The base URL, for example `http://127.0.0.1:4301`.
 * @returns The context for each case.
 */
export function caseContext(url: string): CaseContext {
  const defaultKey = crypto.randomUUID()
  // A case that fails early does not await its background requests. The runner settles them
  // before the app stops, so no request fails after its case.
  const pending = new Set<Promise<void>>()
  const track = (answer: Promise<Answer>): Promise<Answer> => {
    const settled: Promise<void> = answer.then(
      () => undefined,
      () => undefined,
    )
    pending.add(settled)
    void settled.then(() => pending.delete(settled))
    return answer
  }
  async function send(request: Send): Promise<Answer> {
    const headers = new Headers(request.headers)
    headers.set('content-type', request.contentType ?? 'application/json')
    if (request.rawKey !== undefined) headers.set('idempotency-key', request.rawKey)
    else if (request.key !== null) headers.set('idempotency-key', `"${request.key ?? defaultKey}"`)
    const method = request.method ?? 'POST'
    const body = request.body ?? ORDER
    const response = await fetch(`${url}${request.path}`, {
      method,
      headers,
      ...(method === 'GET' || method === 'HEAD' ? {} : { body: body as BodyInit }),
    })
    const bytes = new Uint8Array(await response.arrayBuffer())
    return {
      status: response.status,
      headers: response.headers,
      bytes,
      text: new TextDecoder().decode(bytes),
    }
  }
  const context: CaseContext = {
    url,
    path: label => `/c/${label}-${crypto.randomUUID().slice(0, 8)}`,
    key: () => crypto.randomUUID(),
    sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
    send: request => track(send(request)),
    async count(path) {
      const response = await fetch(`${url}/_conformance/count?path=${encodeURIComponent(path)}`)
      assert.equal(response.status, 200, 'GET /_conformance/count answers 200')
      return ((await response.json()) as { count: number }).count
    },
    async settle() {
      await Promise.all(pending)
    },
  }
  return context
}

const replayed = (a: Answer) => a.headers.get(REPLAYED_HEADER[0])

function assertFirst(a: Answer, message = 'a first request') {
  assert.equal(a.status, 201, `${message}: the status of the handler`)
  assert.equal(replayed(a), null, `${message}: no ${REPLAYED_HEADER[0]} header`)
}

function assertReplay(a: Answer, first: Answer) {
  assert.equal(replayed(a), REPLAYED_HEADER[1], `a replay has ${REPLAYED_HEADER.join(': ')}`)
  assert.equal(a.status, first.status, 'a replay has the saved status')
  assert.equal(a.text, first.text, 'a replay has the saved body')
}

function assertProblem(a: Answer, name: ProblemName) {
  const problem = PROBLEMS[name]
  assert.equal(a.status, problem.status, `the status of ${name}`)
  assert.match(
    a.headers.get('content-type') ?? '',
    /^application\/problem\+json\b/,
    `${name} has Content-Type: application/problem+json`,
  )
  assert.equal(a.headers.get('content-language'), 'en', `${name} has Content-Language: en`)
  assert.deepEqual(
    JSON.parse(a.text),
    problem,
    `the body of ${name} is the problem of problems.json`,
  )
  if (name === 'in-progress')
    assert.equal(a.headers.get('retry-after'), '1', 'in-progress has Retry-After: 1')
}

function multipart(boundary: string, qty: string) {
  return [
    `--${boundary}`,
    'Content-Disposition: form-data; name="sku"',
    '',
    'TBL-OAK-180',
    `--${boundary}`,
    'Content-Disposition: form-data; name="qty"',
    '',
    qty,
    `--${boundary}`,
    'Content-Disposition: form-data; name="note"; filename="note.txt"',
    'Content-Type: text/plain',
    '',
    'Leave at the door.',
    `--${boundary}--`,
    '',
  ].join('\r\n')
}

const KEY_255 = 'k'.repeat(255)

type Case = Omit<ConformanceCase, 'profile'>

const defaults: Case[] = [
  {
    name: 'FR-6: a new key runs the handler one time',
    async run(t) {
      const path = t.path('new')
      const first = await t.send({ path })
      assertFirst(first)
      assert.equal(await t.count(path), 1)
    },
  },
  {
    name: 'FR-7: a retry gets the saved response, and the handler does not run',
    async run(t) {
      const path = t.path('retry')
      const first = await t.send({ path })
      const retry = await t.send({ path })
      assertReplay(retry, first)
      assert.equal(
        retry.headers.get('location'),
        first.headers.get('location'),
        'a replay has Location',
      )
      assert.equal(await t.count(path), 1)
    },
  },
  {
    name: 'NFR-2: a replay has the saved headers, and never Set-Cookie',
    async run(t) {
      const path = t.path('headers')
      const first = await t.send({ path })
      assert.notEqual(first.headers.get('set-cookie'), null, 'the first response has Set-Cookie')
      const retry = await t.send({ path })
      assertReplay(retry, first)
      for (const name of ['content-type', 'location', 'etag']) {
        assert.equal(retry.headers.get(name), first.headers.get(name), `a replay has ${name}`)
      }
      for (const name of ['set-cookie', 'x-request-id', 'x-saved']) {
        assert.equal(retry.headers.get(name), null, `a replay has no ${name}`)
      }
    },
  },
  {
    name: 'FR-8: a retry during the first request gets 409 in-progress',
    async run(t) {
      const path = t.path('concurrent')
      const first = t.send({ path, headers: { 'X-Respond-Delay': '2000' } })
      await t.sleep(500)
      assertProblem(await t.send({ path }), 'in-progress')
      assertFirst(await first)
      assert.equal(await t.count(path), 1)
    },
  },
  {
    name: 'FR-9: a key with another body gets 422 key-reused',
    async run(t) {
      const path = t.path('reused')
      await t.send({ path })
      assertProblem(await t.send({ path, body: '{"sku":"TBL-OAK-180","qty":2}' }), 'key-reused')
      assert.equal(await t.count(path), 1)
    },
  },
  {
    name: 'protocol FR-4: another body during the first request gets 422 key-reused',
    async run(t) {
      const path = t.path('reused-in-flight')
      const first = t.send({ path, headers: { 'X-Respond-Delay': '1500' } })
      await t.sleep(500)
      assertProblem(await t.send({ path, body: '{"qty":2}' }), 'key-reused')
      await first
    },
  },
  {
    name: 'protocol FR-3: another query string is another fingerprint',
    async run(t) {
      const path = t.path('query')
      await t.send({ path: `${path}?draft=1` })
      assertProblem(await t.send({ path: `${path}?draft=2` }), 'key-reused')
    },
  },
  {
    name: 'FR-10: a required path refuses a request with no key',
    async run(t) {
      const before = await t.count('/required')
      assertProblem(await t.send({ path: '/required', key: null }), 'missing-key')
      assert.equal(await t.count('/required'), before)
    },
  },
  {
    name: 'FR-10: a required path runs a request with a key',
    async run(t) {
      assertFirst(await t.send({ path: '/required' }))
    },
  },
  {
    name: 'FR-10: a path that is not required runs each request with no key',
    async run(t) {
      const path = t.path('optional')
      assertFirst(await t.send({ path, key: null }))
      assertFirst(await t.send({ path, key: null }))
      assert.equal(await t.count(path), 2)
    },
  },
  {
    name: 'FR-10: a key out of the format gets 400 invalid-key',
    async run(t) {
      const path = t.path('invalid')
      for (const rawKey of [
        '"abc"',
        '"abcdefghijklmno"',
        `"${'k'.repeat(256)}"`,
        '"abcdefgh ijklmnop"',
        '"abcdefghijklmnop";a=1',
        '"aaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbb"',
        ':YWJjZGVmZ2hpamtsbW5vcA==:',
      ]) {
        assertProblem(await t.send({ path, rawKey }), 'invalid-key')
      }
      assert.equal(await t.count(path), 0)
    },
  },
  {
    name: 'protocol FR-1: a bare token and a quoted string are the same key',
    async run(t) {
      const path = t.path('bare')
      const key = t.key()
      const first = await t.send({ path, rawKey: key })
      assertFirst(first)
      assertReplay(await t.send({ path, rawKey: `"${key}"` }), first)
    },
  },
  {
    name: 'protocol FR-1: a key of 255 characters is valid',
    async run(t) {
      const path = t.path('long')
      const first = await t.send({ path, key: KEY_255 })
      assertFirst(first)
      assertReplay(await t.send({ path, key: KEY_255 }), first)
    },
  },
  {
    name: 'protocol FR-1: an empty header counts as no key',
    async run(t) {
      const path = t.path('empty-key')
      assertFirst(await t.send({ path, rawKey: '' }))
      assertFirst(await t.send({ path, rawKey: '' }))
    },
  },
  {
    name: 'FR-11: two users with one key get two records',
    async run(t) {
      const path = t.path('users')
      const a = await t.send({ path, headers: { 'X-User': 'alice' } })
      const b = await t.send({ path, headers: { 'X-User': 'bob' } })
      assertFirst(a)
      assertFirst(b)
      assertReplay(await t.send({ path, headers: { 'X-User': 'alice' } }), a)
      assert.equal(await t.count(path), 2)
    },
  },
  {
    name: 'FR-11: with no user, the Authorization header is the scope',
    async run(t) {
      const path = t.path('authorization')
      const a = await t.send({ path, headers: { Authorization: 'Bearer token-a' } })
      assertFirst(await t.send({ path, headers: { Authorization: 'Bearer token-b' } }))
      assertReplay(await t.send({ path, headers: { Authorization: 'Bearer token-a' } }), a)
      assert.equal(await t.count(path), 2)
    },
  },
  {
    name: 'FR-11: a key is scoped to the path',
    async run(t) {
      const one = t.path('scope-path')
      const two = `${one}-other`
      assertFirst(await t.send({ path: one }))
      assertFirst(await t.send({ path: two }))
    },
  },
  {
    name: 'FR-11: a key is scoped to the method',
    async run(t) {
      const path = t.path('scope-method')
      assertFirst(await t.send({ path }))
      assertFirst(await t.send({ path, method: 'PATCH' }))
      assert.equal(await t.count(path), 2)
    },
  },
  {
    name: 'a PUT has no protection with the default methods',
    async run(t) {
      const path = t.path('put')
      await t.send({ path, method: 'PUT' })
      assert.equal(replayed(await t.send({ path, method: 'PUT' })), null)
      assert.equal(await t.count(path), 2)
    },
  },
  {
    name: 'FR-12: a 500 releases the key',
    async run(t) {
      const path = t.path('500')
      assert.equal((await t.send({ path, headers: { 'X-Respond-Status': '500' } })).status, 500)
      assertFirst(await t.send({ path }), 'the retry')
      assert.equal(await t.count(path), 2)
    },
  },
  {
    name: 'FR-12: a 408, a 425 and a 429 release the key',
    async run(t) {
      for (const status of ['408', '425', '429']) {
        const path = t.path(`status-${status}`)
        assert.equal(
          (await t.send({ path, headers: { 'X-Respond-Status': status } })).status,
          Number(status),
        )
        assertFirst(await t.send({ path }), `the retry after ${status}`)
      }
    },
  },
  {
    name: 'FR-12: an exception of the handler releases the key',
    async run(t) {
      const path = t.path('throw')
      const failed = await t.send({ path, headers: { 'X-Respond-Throw': '1' } })
      assert.ok(failed.status >= 500, `the framework answers 5xx, not ${failed.status}`)
      assertFirst(await t.send({ path }), 'the retry')
      assert.equal(await t.count(path), 2)
    },
  },
  {
    name: 'protocol FR-5: a 4xx of the handler is saved',
    async run(t) {
      const path = t.path('404')
      const first = await t.send({ path, headers: { 'X-Respond-Status': '404' } })
      assert.equal(first.status, 404)
      assertReplay(await t.send({ path }), first)
      assert.equal(await t.count(path), 1)
    },
  },
  {
    name: 'the handler gets the body that the middleware hashed',
    async run(t) {
      const path = t.path('body')
      const first = await t.send({ path })
      const json = JSON.parse(first.text) as { bodyBytes: number; bodySha256: string }
      assert.equal(json.bodyBytes, encoder.encode(ORDER).byteLength)
      const digest = await crypto.subtle.digest('SHA-256', encoder.encode(ORDER))
      const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
      assert.equal(json.bodySha256, hex)
    },
  },
  {
    name: 'a URL-encoded form gets a replay',
    async run(t) {
      const path = t.path('form')
      const contentType = 'application/x-www-form-urlencoded'
      const first = await t.send({ path, contentType, body: 'sku=TBL-OAK-180&qty=1' })
      assertFirst(first)
      assertReplay(await t.send({ path, contentType, body: 'sku=TBL-OAK-180&qty=1' }), first)
      assertProblem(
        await t.send({ path, contentType, body: 'sku=TBL-OAK-180&qty=2' }),
        'key-reused',
      )
    },
  },
  {
    name: 'FR-9: two multipart bodies with other boundaries are the same request',
    async run(t) {
      const path = t.path('multipart')
      const send = (boundary: string, qty = '1') =>
        t.send({
          path,
          contentType: `multipart/form-data; boundary=${boundary}`,
          body: multipart(boundary, qty),
        })
      const first = await send('----FormBoundaryA1b2C3d4')
      assertFirst(first)
      assertReplay(await send('----FormBoundaryZ9y8X7w6'), first)
      assertProblem(await send('----FormBoundaryQ5r6S7t8', '2'), 'key-reused')
      assert.equal(await t.count(path), 1)
    },
  },
  {
    name: 'an empty body gets a replay',
    async run(t) {
      const path = t.path('no-body')
      const first = await t.send({ path, body: '', contentType: 'text/plain' })
      assertFirst(first)
      assertReplay(await t.send({ path, body: '', contentType: 'text/plain' }), first)
    },
  },
  {
    name: 'a path with percent-encoding gets a replay',
    async run(t) {
      const path = `${t.path('encoded')}-caf%C3%A9`
      const first = await t.send({ path })
      assertFirst(first)
      assertReplay(await t.send({ path }), first)
    },
  },
  {
    name: 'a body of 100 KiB gets a replay',
    async run(t) {
      const path = t.path('large')
      const body = JSON.stringify({ note: 'x'.repeat(100 * 1024) })
      const first = await t.send({ path, body })
      assertFirst(first)
      assertReplay(await t.send({ path, body }), first)
    },
  },
]

const custom: Case[] = [
  {
    name: 'custom: required true refuses each request with no key',
    async run(t) {
      const path = t.path('required')
      assertProblem(await t.send({ path, key: null }), 'missing-key')
      assert.equal(await t.count(path), 0)
    },
  },
  {
    name: 'custom: the methods option protects PUT',
    async run(t) {
      const path = t.path('put')
      const first = await t.send({ path, method: 'PUT' })
      assertReplay(await t.send({ path, method: 'PUT' }), first)
    },
  },
  {
    name: 'custom: saveServerErrors saves a 500',
    async run(t) {
      const path = t.path('500')
      const first = await t.send({ path, headers: { 'X-Respond-Status': '500' } })
      assertReplay(await t.send({ path }), first)
      assert.equal(await t.count(path), 1)
    },
  },
  {
    name: 'custom: a 429 releases the key also with saveServerErrors',
    async run(t) {
      const path = t.path('429')
      await t.send({ path, headers: { 'X-Respond-Status': '429' } })
      assertFirst(await t.send({ path }), 'the retry')
    },
  },
  {
    name: 'custom: saveHeaders keeps X-Saved',
    async run(t) {
      const path = t.path('save-headers')
      const first = await t.send({ path })
      const retry = await t.send({ path })
      assertReplay(retry, first)
      assert.equal(retry.headers.get('x-saved'), first.headers.get('x-saved'))
      assert.equal(retry.headers.get('set-cookie'), null)
    },
  },
  {
    name: 'custom: a response over maxResponseBytes replays its status and headers with an empty body',
    async run(t) {
      const path = t.path('big-response')
      const first = await t.send({ path, headers: { 'X-Respond-Size': '2000' } })
      assert.ok(first.bytes.byteLength > 2000)
      const retry = await t.send({ path })
      assert.equal(replayed(retry), REPLAYED_HEADER[1])
      assert.equal(retry.status, 201)
      assert.equal(retry.headers.get('location'), first.headers.get('location'))
      assert.equal(retry.bytes.byteLength, 0)
    },
  },
  {
    name: 'custom: a body over maxBodyBytes has no protection',
    async run(t) {
      const path = t.path('big-body')
      const body = JSON.stringify({ note: 'x'.repeat(3_000) })
      assertFirst(await t.send({ path, body }))
      assertFirst(await t.send({ path, body }))
      assert.equal(await t.count(path), 2)
    },
  },
  {
    name: 'FR-13: a record expires after ttl',
    async run(t) {
      const path = t.path('ttl')
      assertFirst(await t.send({ path }))
      await t.sleep(3_200)
      assertFirst(await t.send({ path }), 'a request after the ttl')
      assert.equal(await t.count(path), 2)
    },
  },
  {
    name: 'FR-13: a lock expires after lockTimeout',
    async run(t) {
      const path = t.path('lock')
      const slow = t.send({ path, headers: { 'X-Respond-Delay': '4500' } })
      await t.sleep(3_200)
      const retry = await t.send({ path })
      assertFirst(retry, 'a request after the lock timeout')
      await slow
      assertReplay(await t.send({ path }), retry)
      assert.equal(await t.count(path), 2)
    },
  },
]

/**
 * Each case of the suite, in the order that the runner runs them.
 *
 * @returns The cases of the two profiles.
 */
export function conformanceCases(): ConformanceCase[] {
  return [
    ...defaults.map(c => ({ ...c, profile: 'default' as const })),
    ...custom.map(c => ({ ...c, profile: 'custom' as const })),
  ]
}
