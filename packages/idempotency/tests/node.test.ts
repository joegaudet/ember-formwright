// The Node.js helpers that the Express, Koa, Fastify and NestJS middlewares share: read the raw
// body and put it back, capture a response for the save, and write a saved response.
import { describe, test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, request as httpRequest } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { text } from 'node:stream/consumers'
import { captureNodeResponse, readNodeBody, writeNodeResponse } from '../src/index.ts'
import type { SavedResponse } from '../src/index.ts'

type Handler = (req: IncomingMessage, res: ServerResponse) => void | Promise<void>

let handler: Handler = (_req, res) => {
  res.end()
}
let server: Server
let base: string

before(async () => {
  server = createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch(error => {
      res.statusCode = 599
      res.end(String(error instanceof Error ? error.message : error))
    })
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
after(() => new Promise<void>(resolve => server.close(() => resolve())))

/** Sends a body in chunks, with Transfer-Encoding: chunked, and a pause between the chunks. */
function sendChunked(chunks: string[]): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(`${base}/`, { method: 'POST' }, async res => {
      resolve({ status: res.statusCode ?? 0, body: await text(res) })
    })
    req.on('error', reject)
    void (async () => {
      for (const chunk of chunks) {
        req.write(chunk)
        await new Promise(r => setTimeout(r, 5))
      }
      req.end()
    })()
  })
}

const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

describe('readNodeBody', () => {
  test('reads the raw body, and the next reader gets the same bytes', async () => {
    handler = async (req, res) => {
      const read = await readNodeBody(req, 1_000)
      res.end(JSON.stringify({ read: decode(read), next: await text(req) }))
    }
    const response = await fetch(base, { method: 'POST', body: '{"qty":1}' })
    assert.deepEqual(await response.json(), { read: '{"qty":1}', next: '{"qty":1}' })
  })

  test('reads a body of many chunks, bigger than the buffer of the stream', async () => {
    const body = 'x'.repeat(1_000_000)
    handler = async (req, res) => {
      const read = await readNodeBody(req, 2_000_000)
      const next = await text(req)
      res.end(JSON.stringify({ read: read.byteLength, next: next.length, same: next === body }))
    }
    const response = await fetch(base, { method: 'POST', body })
    assert.deepEqual(await response.json(), { read: 1_000_000, next: 1_000_000, same: true })
  })

  test('reads a chunked body that arrives over time', async () => {
    handler = async (req, res) => {
      const read = await readNodeBody(req, 1_000)
      res.end(`${decode(read)}|${await text(req)}`)
    }
    assert.deepEqual(await sendChunked(['ab', 'cd', 'ef']), { status: 200, body: 'abcdef|abcdef' })
  })

  test('stops after the limit, and the next reader still gets each byte', async () => {
    handler = async (req, res) => {
      const read = await readNodeBody(req, 3)
      res.end(`${read.byteLength > 3}|${await text(req)}`)
    }
    assert.deepEqual(await sendChunked(['ab', 'cd', 'ef', 'gh']), {
      status: 200,
      body: 'true|abcdefgh',
    })
  })

  test('an empty body gives no bytes, and the next reader still gets the end', async () => {
    handler = async (req, res) => {
      const read = await readNodeBody(req, 1_000)
      res.end(`${read.byteLength}|${await text(req)}|end`)
    }
    const response = await fetch(base, { method: 'POST', body: '' })
    assert.equal(await response.text(), '0||end')
  })

  test('a body that another reader took throws, so the fingerprint is never of nothing', async () => {
    handler = async (req, res) => {
      await text(req)
      await readNodeBody(req, 1_000)
      res.end('read')
    }
    const response = await fetch(base, { method: 'POST', body: '{"qty":1}' })
    assert.equal(response.status, 599)
    assert.match(await response.text(), /read the request body before the middleware/)
  })

  test('a request with no body after another reader gives no bytes', async () => {
    handler = async (req, res) => {
      await text(req)
      res.end(String((await readNodeBody(req, 1_000)).byteLength))
    }
    const response = await fetch(base, { method: 'POST' })
    assert.equal(await response.text(), '0')
  })
})

describe('captureNodeResponse', () => {
  const capture = (limit = 1_000) => {
    const saved: SavedResponse[] = []
    let release!: () => void
    const gate = new Promise<void>(resolve => (release = resolve))
    return {
      saved,
      release,
      start(res: ServerResponse) {
        return captureNodeResponse(res, {
          limit,
          save: async response => {
            saved.push(response)
            await gate
          },
          onError: error => assert.fail(String(error)),
        })
      },
    }
  }

  test('captures the status, the headers and the body that the handler writes', async () => {
    const c = capture()
    c.release()
    handler = (_req, res) => {
      c.start(res)
      res.statusCode = 201
      res.setHeader('Content-Type', 'application/json')
      res.setHeader('Link', ['</a>; rel="a"', '</b>; rel="b"'])
      res.write('{"id":')
      res.end(Buffer.from('41}'))
    }
    const response = await fetch(base, { method: 'POST' })
    assert.equal(await response.text(), '{"id":41}')
    const [saved] = c.saved
    assert.equal(saved?.status, 201)
    assert.equal(decode(saved?.body ?? new Uint8Array()), '{"id":41}')
    assert.deepEqual(saved?.headers, [
      ['content-type', 'application/json'],
      ['link', '</a>; rel="a"'],
      ['link', '</b>; rel="b"'],
    ])
  })

  test('captures a string with a null encoding, as Fastify writes it', async () => {
    const c = capture()
    c.release()
    handler = (_req, res) => {
      c.start(res)
      res.writeHead(201, { 'content-type': 'text/plain' })
      // Fastify calls res.end(payload, null, null).
      ;(res.end as (...args: unknown[]) => void)('ok', null, null)
    }
    const response = await fetch(base, { method: 'POST' })
    assert.equal(await response.text(), 'ok')
    assert.equal(decode(c.saved[0]?.body ?? new Uint8Array()), 'ok')
  })

  test('captures the status and the headers of writeHead', async () => {
    const c = capture()
    c.release()
    handler = (_req, res) => {
      c.start(res)
      res.writeHead(202, 'Accepted', { Location: '/jobs/1', 'Content-Type': 'text/plain' })
      res.end('queued', 'utf8')
    }
    await (await fetch(base, { method: 'POST' })).text()
    assert.equal(c.saved[0]?.status, 202)
    assert.deepEqual(
      new Map(c.saved[0]?.headers),
      new Map([
        ['location', '/jobs/1'],
        ['content-type', 'text/plain'],
      ]),
    )
  })

  test('captures the headers of writeHead given as a flat array', async () => {
    const c = capture()
    c.release()
    handler = (_req, res) => {
      c.start(res)
      res.setHeader('ETag', '"1"')
      res.writeHead(200, ['Content-Type', 'text/plain', 'Location', '/a'])
      res.end()
    }
    await (await fetch(base, { method: 'POST' })).text()
    assert.deepEqual(
      new Map(c.saved[0]?.headers),
      new Map([
        ['etag', '"1"'],
        ['content-type', 'text/plain'],
        ['location', '/a'],
      ]),
    )
  })

  test('the response ends only after the save', async () => {
    const c = capture()
    let ended = false
    handler = (_req, res) => {
      c.start(res)
      res.on('finish', () => (ended = true))
      res.end('done')
    }
    const response = fetch(base, { method: 'POST' })
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.equal(c.saved.length, 1)
    assert.equal(ended, false)
    c.release()
    assert.equal(await (await response).text(), 'done')
    assert.equal(ended, true)
  })

  test('keeps the body up to the limit, and gives more than the limit past it', async () => {
    const c = capture(4)
    c.release()
    handler = (_req, res) => {
      c.start(res)
      res.write('abc')
      res.write('def')
      res.end('ghi')
    }
    assert.equal(await (await fetch(base, { method: 'POST' })).text(), 'abcdefghi')
    assert.ok((c.saved[0]?.body.byteLength ?? 0) > 4)
  })

  test('after stop, end does not save', async () => {
    const c = capture()
    c.release()
    handler = (_req, res) => {
      const stop = c.start(res)
      stop()
      res.statusCode = 500
      res.end('boom')
    }
    assert.equal(await (await fetch(base, { method: 'POST' })).text(), 'boom')
    assert.equal(c.saved.length, 0)
  })

  test('a failed save still sends the response, and reports the error', async () => {
    const errors: unknown[] = []
    handler = (_req, res) => {
      captureNodeResponse(res, {
        limit: 1_000,
        save: () => Promise.reject(new Error('the store is down')),
        onError: error => errors.push(error),
      })
      res.end('sent')
    }
    assert.equal(await (await fetch(base, { method: 'POST' })).text(), 'sent')
    assert.match(String(errors[0]), /the store is down/)
  })
})

describe('writeNodeResponse', () => {
  test('writes the status, each header and the body', async () => {
    handler = (_req, res) =>
      writeNodeResponse(res, {
        status: 409,
        headers: [
          ['content-type', 'application/problem+json'],
          ['link', '</a>'],
          ['link', '</b>'],
        ],
        body: new TextEncoder().encode('{"status":409}'),
      })
    const response = await fetch(base, { method: 'POST' })
    assert.equal(response.status, 409)
    assert.equal(response.headers.get('content-type'), 'application/problem+json')
    assert.equal(response.headers.get('link'), '</a>, </b>')
    assert.equal(response.headers.get('content-length'), '14')
    assert.equal(await response.text(), '{"status":409}')
  })

  test('writes an empty body', async () => {
    handler = (_req, res) =>
      writeNodeResponse(res, { status: 201, headers: [], body: new Uint8Array() })
    const response = await fetch(base, { method: 'POST' })
    assert.equal(response.status, 201)
    assert.equal(await response.text(), '')
  })
})
