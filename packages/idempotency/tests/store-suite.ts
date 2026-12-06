// The shared store suite (FR-14 of the plan, FR-8 of the protocol page). MemoryStore,
// RedisStore and SqlStore run the same cases. A store of your own can run them too:
//
//   storeSuite('MyStore', { open: async () => ({ stores: [a, b], ... }) })
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import type { Claim, IdempotencyStore, SavedResponse } from '../src/index.ts'

/** One backend under test: two stores on it, as two processes have, and its clock. */
export interface StoreBackend {
  /**
   * Two stores on the same records, each with its own client or pool, as two processes have
   * them. A store in memory gives the same store two times.
   */
  readonly stores: readonly [IdempotencyStore, IdempotencyStore]
  /** Moves the clock of the stores forward. A store on a real clock waits. */
  advance(ms: number): Promise<void>
  /**
   * `true` when `advance` moves a fake clock. The suite then tests that a record is live at its
   * exact expiry time, and expires 1 ms later.
   */
  readonly exactClock: boolean
  /** Removes each key, row or table of the suite, and closes each client. */
  close(): Promise<void>
}

/** The options of {@link storeSuite}. */
export interface StoreSuiteOptions {
  /** Why the suite cannot run, for example a variable that is not set. */
  readonly skip?: string | false
  /** Makes the backend one time, before the first case. */
  open(): Promise<StoreBackend>
}

/** The lock timeout and the ttl of the suite. A store on a real clock waits about 7 units. */
export const UNIT = 250

/** The number of claims that start at the same time in the FR-14 case. */
export const CONCURRENCY = 50

const FINGERPRINT_A = 'a'.repeat(64)
const FINGERPRINT_B = 'b'.repeat(64)

/** A random store key: 64 hex characters, as the engine makes them. */
export function newKey(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), b =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}

/** Each byte value, two times, so that no encoding can change the body and keep its length. */
const BINARY = Uint8Array.from({ length: 512 }, (_, i) => (i * 7) % 256)

function response(): SavedResponse {
  return {
    status: 201,
    headers: [
      ['content-type', 'application/json'],
      ['location', '/orders/41'],
      ['link', '</a>; rel="a"'],
      ['link', '</b>; rel="b"'],
      ['x-saved', 'a "quote", a \\ backslash, and café'],
    ],
    body: BINARY.slice(),
  }
}

const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

function assertClaimed(claim: Claim): string {
  assert.equal(claim.outcome, 'claimed')
  assert.ok(claim.outcome === 'claimed' && claim.token.length > 0, 'a claim has a token')
  return claim.token
}

function assertInFlight(claim: Claim, fingerprint: string) {
  assert.deepEqual(claim, { outcome: 'in-flight', fingerprint })
}

function assertCompleted(claim: Claim, fingerprint: string, expected: SavedResponse) {
  assert.equal(claim.outcome, 'completed')
  if (claim.outcome !== 'completed') return
  assert.equal(claim.fingerprint, fingerprint)
  assert.equal(claim.response.status, expected.status)
  assert.deepEqual(
    claim.response.headers.map(([name, value]) => [name, value]),
    expected.headers.map(([name, value]) => [name, value]),
  )
  assert.ok(claim.response.body instanceof Uint8Array, 'the body is a Uint8Array')
  assert.deepEqual([...claim.response.body], [...expected.body])
}

/**
 * Runs each case of the store contract against a backend.
 *
 * @param name - The name of the suite in the output.
 * @param options - How to open the backend, and why to skip it.
 */
export function storeSuite(name: string, options: StoreSuiteOptions): void {
  describe(name, { skip: options.skip ?? false }, () => {
    let backend: StoreBackend
    let store: IdempotencyStore
    let other: IdempotencyStore
    before(async () => {
      backend = await options.open()
      ;[store, other] = backend.stores
    })
    after(() => backend?.close())

    // A store on a real clock waits part of a unit. On a fake clock, the exact expiry time.
    const live = (ms: number) => (backend.exactClock ? ms : ms / 2)
    const expired = (ms: number) => (backend.exactClock ? 1 : ms / 2 + UNIT / 2)

    test('the first claim wins, and a second claim sees the record in flight', async () => {
      const key = newKey()
      assertClaimed(await store.claim(key, FINGERPRINT_A, UNIT))
      assertInFlight(await other.claim(key, FINGERPRINT_B, UNIT), FINGERPRINT_A)
    })

    test('each claim gets a new token', async () => {
      const one = assertClaimed(await store.claim(newKey(), FINGERPRINT_A, UNIT))
      const two = assertClaimed(await store.claim(newKey(), FINGERPRINT_A, UNIT))
      assert.notEqual(one, two)
    })

    test('a completed record gives its response and its fingerprint', async () => {
      const key = newKey()
      const token = assertClaimed(await store.claim(key, FINGERPRINT_A, UNIT))
      await store.complete(key, token, response(), UNIT)
      assertCompleted(await other.claim(key, FINGERPRINT_B, UNIT), FINGERPRINT_A, response())
    })

    test('a binary body and repeated headers survive a round trip', async () => {
      const key = newKey()
      const token = assertClaimed(await store.claim(key, FINGERPRINT_A, UNIT))
      const saved = response()
      await store.complete(key, token, saved, UNIT)
      const claim = await other.claim(key, FINGERPRINT_A, UNIT)
      assertCompleted(claim, FINGERPRINT_A, saved)
      if (claim.outcome !== 'completed') return
      assert.equal(claim.response.body.byteLength, 512)
      assert.deepEqual(
        claim.response.headers.filter(([name]) => name === 'link').map(([, value]) => value),
        ['</a>; rel="a"', '</b>; rel="b"'],
      )
    })

    test('a response with no headers and an empty body stays so', async () => {
      const key = newKey()
      const token = assertClaimed(await store.claim(key, FINGERPRINT_A, UNIT))
      const empty: SavedResponse = { status: 204, headers: [], body: new Uint8Array(0) }
      await store.complete(key, token, empty, UNIT)
      assertCompleted(await other.claim(key, FINGERPRINT_A, UNIT), FINGERPRINT_A, empty)
    })

    test('the saved response is a copy', async () => {
      const key = newKey()
      const token = assertClaimed(await store.claim(key, FINGERPRINT_A, UNIT))
      const saved = response()
      await store.complete(key, token, saved, UNIT)
      saved.body[0] = 99
      ;(saved.headers as [string, string][])[0]![1] = 'text/plain'
      assertCompleted(await other.claim(key, FINGERPRINT_A, UNIT), FINGERPRINT_A, response())
    })

    test('a release lets the next request claim the key', async () => {
      const key = newKey()
      const token = assertClaimed(await store.claim(key, FINGERPRINT_A, UNIT))
      await store.release(key, token)
      const next = assertClaimed(await other.claim(key, FINGERPRINT_B, UNIT))
      assert.notEqual(next, token)
    })

    test('a lock expires after the lock timeout, and is live until then', async () => {
      const key = newKey()
      assertClaimed(await store.claim(key, FINGERPRINT_A, UNIT))
      await backend.advance(live(UNIT))
      assertInFlight(await other.claim(key, FINGERPRINT_B, UNIT), FINGERPRINT_A)
      await backend.advance(expired(UNIT))
      assertClaimed(await other.claim(key, FINGERPRINT_B, UNIT))
    })

    test('a record expires after the ttl, and is live until then', async () => {
      const key = newKey()
      const token = assertClaimed(await store.claim(key, FINGERPRINT_A, UNIT))
      await store.complete(key, token, response(), 2 * UNIT)
      await backend.advance(live(2 * UNIT))
      assertCompleted(await other.claim(key, FINGERPRINT_A, UNIT), FINGERPRINT_A, response())
      await backend.advance(expired(2 * UNIT))
      assertClaimed(await other.claim(key, FINGERPRINT_A, UNIT))
    })

    test('the ttl starts when the record completes', async () => {
      // A ttl from the claim ends before the last claim. A slow runner only adds time between
      // the steps, so the ttl from the completion has a margin of 1.5 units.
      const key = newKey()
      const token = assertClaimed(await store.claim(key, FINGERPRINT_A, 4 * UNIT))
      await backend.advance(2 * UNIT)
      await store.complete(key, token, response(), 2 * UNIT)
      await backend.advance(UNIT / 2)
      assertCompleted(await other.claim(key, FINGERPRINT_A, UNIT), FINGERPRINT_A, response())
    })

    test('a claim takes over an expired lock, and the stale token cannot complete or release', async () => {
      const key = newKey()
      const stale = assertClaimed(await store.claim(key, FINGERPRINT_A, UNIT))
      await backend.advance(UNIT + UNIT / 2)
      const newer = assertClaimed(await other.claim(key, FINGERPRINT_B, 5 * UNIT))
      assert.notEqual(newer, stale)
      await store.complete(key, stale, response(), 5 * UNIT)
      assertInFlight(await store.claim(key, FINGERPRINT_A, UNIT), FINGERPRINT_B)
      await store.release(key, stale)
      assertInFlight(await store.claim(key, FINGERPRINT_A, UNIT), FINGERPRINT_B)
      await other.complete(key, newer, response(), 5 * UNIT)
      assertCompleted(await store.claim(key, FINGERPRINT_A, UNIT), FINGERPRINT_B, response())
    })

    test('a wrong token cannot complete or release a record', async () => {
      const key = newKey()
      assertClaimed(await store.claim(key, FINGERPRINT_A, UNIT))
      await other.complete(key, crypto.randomUUID(), response(), UNIT)
      assertInFlight(await other.claim(key, FINGERPRINT_A, UNIT), FINGERPRINT_A)
      await other.release(key, crypto.randomUUID())
      assertInFlight(await other.claim(key, FINGERPRINT_A, UNIT), FINGERPRINT_A)
    })

    test('a completed record does not change', async () => {
      const key = newKey()
      const token = assertClaimed(await store.claim(key, FINGERPRINT_A, UNIT))
      await store.complete(key, token, response(), 5 * UNIT)
      const other500: SavedResponse = { status: 500, headers: [], body: new Uint8Array([1]) }
      await store.complete(key, token, other500, 5 * UNIT)
      await store.release(key, token)
      assertCompleted(await other.claim(key, FINGERPRINT_A, UNIT), FINGERPRINT_A, response())
    })

    test('complete and release of a key with no record do nothing', async () => {
      const key = newKey()
      await store.complete(key, crypto.randomUUID(), response(), UNIT)
      await store.release(key, crypto.randomUUID())
      assertClaimed(await other.claim(key, FINGERPRINT_A, UNIT))
    })

    test('two store keys are two records', async () => {
      assertClaimed(await store.claim(newKey(), FINGERPRINT_A, UNIT))
      assertClaimed(await other.claim(newKey(), FINGERPRINT_A, UNIT))
    })

    test(`FR-14: ${CONCURRENCY} claims at the same time from two processes give exactly one claimed`, async () => {
      const key = newKey()
      // The winner completes at once, so a late claim can also see the completed record.
      const claims = await Promise.all(
        Array.from({ length: CONCURRENCY }, async (_, i) => {
          const from = i % 2 === 0 ? store : other
          const claim = await from.claim(key, FINGERPRINT_A, 10 * UNIT)
          if (claim.outcome === 'claimed')
            await from.complete(key, claim.token, response(), 10 * UNIT)
          return claim
        }),
      )
      const outcomes = claims.map(c => c.outcome)
      assert.equal(outcomes.filter(o => o === 'claimed').length, 1, outcomes.join(', '))
      for (const claim of claims) {
        if (claim.outcome === 'in-flight') assertInFlight(claim, FINGERPRINT_A)
        if (claim.outcome === 'completed') assertCompleted(claim, FINGERPRINT_A, response())
      }
      assertCompleted(await store.claim(key, FINGERPRINT_A, UNIT), FINGERPRINT_A, response())
    })

    test(`${CONCURRENCY} claims at the same time of an expired lock give exactly one claimed`, async () => {
      const key = newKey()
      assertClaimed(await store.claim(key, FINGERPRINT_B, UNIT))
      await backend.advance(UNIT + UNIT / 2)
      const claims = await Promise.all(
        Array.from({ length: CONCURRENCY }, (_, i) =>
          (i % 2 === 0 ? store : other).claim(key, FINGERPRINT_A, 10 * UNIT),
        ),
      )
      const outcomes = claims.map(c => c.outcome)
      assert.equal(outcomes.filter(o => o === 'claimed').length, 1, outcomes.join(', '))
      for (const claim of claims)
        if (claim.outcome !== 'claimed') assertInFlight(claim, FINGERPRINT_A)
    })
  })
}

/**
 * A backend with a fake clock, for a store that takes a `now` option.
 *
 * @returns The clock, and `advance` for {@link StoreBackend}.
 */
export function fakeClock(start = 1_800_000_000_000) {
  let time = start
  return {
    now: () => time,
    advance: (ms: number) => {
      time += ms
      return Promise.resolve()
    },
  }
}

/**
 * Waits on the real clock, for a store whose server keeps the time.
 *
 * @param ms - The time to wait.
 */
export function realAdvance(ms: number): Promise<void> {
  return sleep(ms)
}
