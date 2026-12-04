import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { MemoryStore } from '../src/index.ts'
import type { SavedResponse } from '../src/index.ts'
import { fakeClock, storeSuite } from './store-suite.ts'

storeSuite('MemoryStore: the store suite', {
  open: () => {
    const clock = fakeClock()
    const store = new MemoryStore({ now: clock.now })
    return Promise.resolve({
      stores: [store, store],
      advance: clock.advance,
      exactClock: true,
      close: () => Promise.resolve(),
    })
  },
})

const response: SavedResponse = {
  status: 201,
  headers: [['location', '/orders/41']],
  body: new TextEncoder().encode('{"id":41}'),
}

function clock(start = 1_000_000) {
  let now = start
  return { now: () => now, advance: (ms: number) => (now += ms) }
}

describe('MemoryStore', () => {
  test('the first claim wins, a second claim sees the record in flight', async () => {
    const store = new MemoryStore()
    const first = await store.claim('k', 'fp', 60_000)
    assert.equal(first.outcome, 'claimed')
    assert.deepEqual(await store.claim('k', 'fp', 60_000), {
      outcome: 'in-flight',
      fingerprint: 'fp',
    })
  })

  test('a completed record gives its response and its fingerprint', async () => {
    const store = new MemoryStore()
    const claim = await store.claim('k', 'fp', 60_000)
    assert.equal(claim.outcome, 'claimed')
    await store.complete('k', claim.token, response, 86_400_000)
    assert.deepEqual(await store.claim('k', 'other', 60_000), {
      outcome: 'completed',
      fingerprint: 'fp',
      response,
    })
  })

  test('a release lets the next request claim the key', async () => {
    const store = new MemoryStore()
    const claim = await store.claim('k', 'fp', 60_000)
    assert.equal(claim.outcome, 'claimed')
    await store.release('k', claim.token)
    assert.equal((await store.claim('k', 'fp', 60_000)).outcome, 'claimed')
  })

  test('a lock expires after the lock timeout', async () => {
    const time = clock()
    const store = new MemoryStore({ now: time.now })
    await store.claim('k', 'fp', 60_000)
    time.advance(60_000)
    assert.equal((await store.claim('k', 'fp', 60_000)).outcome, 'in-flight')
    time.advance(1)
    assert.equal((await store.claim('k', 'fp', 60_000)).outcome, 'claimed')
  })

  test('a record expires after the ttl', async () => {
    const time = clock()
    const store = new MemoryStore({ now: time.now })
    const claim = await store.claim('k', 'fp', 60_000)
    assert.equal(claim.outcome, 'claimed')
    await store.complete('k', claim.token, response, 86_400_000)
    time.advance(86_400_000)
    assert.equal((await store.claim('k', 'fp', 60_000)).outcome, 'completed')
    time.advance(1_000)
    assert.equal((await store.claim('k', 'fp', 60_000)).outcome, 'claimed')
  })

  test('an old token cannot complete or release a newer claim', async () => {
    const time = clock()
    const store = new MemoryStore({ now: time.now })
    const old = await store.claim('k', 'fp', 1_000)
    assert.equal(old.outcome, 'claimed')
    time.advance(1_001)
    const newer = await store.claim('k', 'fp', 1_000)
    assert.equal(newer.outcome, 'claimed')
    await store.complete('k', old.token, response, 86_400_000)
    await store.release('k', old.token)
    assert.deepEqual(await store.claim('k', 'fp', 1_000), {
      outcome: 'in-flight',
      fingerprint: 'fp',
    })
  })

  test('the store drops expired records', async () => {
    const time = clock()
    const store = new MemoryStore({ now: time.now })
    for (let i = 0; i < 10; i++) await store.claim(`k${i}`, 'fp', 1_000)
    assert.equal(store.size, 10)
    time.advance(60_000)
    await store.claim('fresh', 'fp', 1_000)
    assert.equal(store.size, 1)
  })

  test('the saved body is a copy', async () => {
    const store = new MemoryStore()
    const claim = await store.claim('k', 'fp', 60_000)
    assert.equal(claim.outcome, 'claimed')
    const body = new TextEncoder().encode('abc')
    await store.complete('k', claim.token, { status: 200, headers: [], body }, 60_000)
    body[0] = 0
    const again = await store.claim('k', 'fp', 60_000)
    assert.equal(again.outcome, 'completed')
    assert.equal(new TextDecoder().decode(again.response.body), 'abc')
  })
})
