// Each pure part of the engine against the shared vectors in protocol/vectors. The engines of
// the other languages load the same files.
import { readFileSync } from 'node:fs'
import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  boundaryOf,
  defaultScope,
  fingerprint,
  multipartParts,
  parseKey,
  problemResponse,
  saveDecision,
  savedHeaders,
  storeKey,
  sha256Hex,
  REPLAYED_HEADER,
  DEFAULTS,
  SAVED_HEADERS,
  NEVER_SAVED_HEADERS,
  fitsResponseLimit,
} from '../src/index.ts'
import type { ProblemName } from '../src/index.ts'

const vectors = new URL('../../../protocol/vectors/', import.meta.url)
const load = (name: string) => JSON.parse(readFileSync(new URL(`${name}.json`, vectors), 'utf8'))

const bodyOf = (c: { body?: string; bodyBase64?: string }) =>
  c.bodyBase64 === undefined
    ? new TextEncoder().encode(c.body ?? '')
    : new Uint8Array(Buffer.from(c.bodyBase64, 'base64'))

describe('keys.json', () => {
  for (const c of load('keys').cases) {
    test(c.name, () => assert.deepEqual(parseKey(c.header), c.expected))
  }
})

describe('store-key.json', () => {
  const data = load('store-key')
  for (const c of data.scopes) {
    test(`scope: ${c.name}`, async () => {
      assert.equal(await defaultScope(c.user, c.authorization), c.expected)
    })
  }
  for (const c of data.storeKeys) {
    test(`store key: ${c.name}`, async () => {
      assert.equal(await storeKey(c.scope, c.method, c.path, c.key), c.expected)
      assert.equal(await sha256Hex(c.input), c.expected)
    })
  }
})

describe('fingerprint.json', () => {
  for (const c of load('fingerprint').cases) {
    test(c.name, async () => {
      const body = bodyOf(c)
      const actual = await fingerprint({
        method: c.method,
        target: c.target,
        contentType: c.contentType,
        body,
      })
      assert.equal(actual, c.expected.fingerprint)
      const boundary = boundaryOf(c.contentType)
      const parts = boundary === undefined ? null : multipartParts(body, boundary)
      assert.equal(parts === null ? 'raw' : 'multipart', c.expected.canonical)
      if (parts !== null) {
        const digests = await Promise.all(parts.map(part => sha256Hex(part)))
        assert.deepEqual(digests, c.expected.partDigests)
      }
    })
  }
})

describe('response.json', () => {
  const data = load('response')

  test('the replay header', () => assert.deepEqual(REPLAYED_HEADER, data.replayHeader))

  test('the defaults', () => {
    assert.deepEqual(DEFAULTS.methods, data.defaults.methods)
    assert.equal(DEFAULTS.ttl, data.defaults.ttlSeconds * 1000)
    assert.equal(DEFAULTS.lockTimeout, data.defaults.lockTimeoutSeconds * 1000)
    assert.equal(DEFAULTS.maxBodyBytes, data.defaults.maxBodyBytes)
    assert.equal(DEFAULTS.maxResponseBytes, data.defaults.maxResponseBytes)
    assert.deepEqual(SAVED_HEADERS, data.savedHeaders)
    assert.deepEqual(NEVER_SAVED_HEADERS, data.neverSaved)
  })

  for (const c of data.statuses) {
    test(`status ${c.status}, saveServerErrors ${c.saveServerErrors}`, () => {
      assert.equal(saveDecision(c.status, c.saveServerErrors), c.expected)
    })
  }

  for (const c of data.headers) {
    test(`headers: ${c.name}`, () => {
      assert.deepEqual(savedHeaders(c.headers, c.saveHeaders), c.expected)
    })
  }

  for (const c of data.bodies) {
    test(`body: ${c.name}`, () => {
      assert.equal(
        fitsResponseLimit(c.bodyBytes, c.maxResponseBytes) ? 'kept' : 'empty',
        c.expected,
      )
    })
  }
})

describe('problems.json', () => {
  const data = load('problems')
  for (const p of data.problems) {
    test(p.name, () => {
      const response = problemResponse(p.name as ProblemName)
      assert.equal(response.status, p.status)
      const headers = Object.fromEntries(response.headers)
      assert.deepEqual(headers, lowerKeys({ ...data.headers, ...p.headers }))
      assert.deepEqual(JSON.parse(new TextDecoder().decode(response.body)), p.body)
    })
  }
})

function lowerKeys(record: Record<string, string>) {
  return Object.fromEntries(Object.entries(record).map(([k, v]) => [k.toLowerCase(), v]))
}
