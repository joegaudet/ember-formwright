import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { createClient } from 'redis'
import { Redis } from 'ioredis'
import { RedisStore } from '../src/index.ts'
import type { SavedResponse } from '../src/index.ts'
import { newKey, realAdvance, storeSuite } from './store-suite.ts'

const REDIS_URL = process.env.FW_IDEM_REDIS_URL
const skip = REDIS_URL ? false : 'FW_IDEM_REDIS_URL is not set'

const response: SavedResponse = {
  status: 201,
  headers: [['location', '/orders/41']],
  body: new TextEncoder().encode('{}'),
}

type Reply = (args: string[]) => unknown

/** A fake node-redis client: it records each command and answers with `reply`. */
function fakeNodeRedis(reply: Reply) {
  const commands: string[][] = []
  return {
    commands,
    client: {
      sendCommand: (args: string[]) => {
        commands.push([...args])
        try {
          return Promise.resolve(reply(args))
        } catch (error) {
          return Promise.reject(error as Error)
        }
      },
    },
  }
}

/** A fake ioredis client: `call(command, args)`. */
function fakeIoredis(reply: Reply) {
  const commands: string[][] = []
  return {
    commands,
    client: {
      call: (command: string, args: string[]) => {
        commands.push([command, ...args])
        return Promise.resolve(reply([command, ...args]))
      },
    },
  }
}

const sha1 = (text: string) => createHash('sha1').update(text).digest('hex')

describe('RedisStore with a fake client', () => {
  test('a claim on node-redis is one SET with NX and PX, under the prefix idempotency:', async () => {
    const fake = fakeNodeRedis(() => 'OK')
    const store = new RedisStore(fake.client)
    const claim = await store.claim('k1', 'f'.repeat(64), 60_000)
    assert.equal(claim.outcome, 'claimed')
    assert.equal(fake.commands.length, 1)
    const [command, key, value, ...rest] = fake.commands[0]!
    assert.equal(command, 'SET')
    assert.equal(key, 'idempotency:k1')
    assert.deepEqual(rest, ['NX', 'PX', '60000'])
    assert.ok(claim.outcome === 'claimed')
    // The value of the Go, Ruby and C# stores, in the same order of fields.
    assert.equal(
      value,
      `{"v":1,"state":"in-flight","fingerprint":"${'f'.repeat(64)}","token":"${claim.token}"}`,
    )
  })

  test('a claim on ioredis sends the same command with call()', async () => {
    const fake = fakeIoredis(() => 'OK')
    const store = new RedisStore(fake.client, { prefix: 'app:' })
    assert.equal((await store.claim('k1', 'fp', 1_500)).outcome, 'claimed')
    assert.equal(fake.commands[0]![0], 'SET')
    assert.equal(fake.commands[0]![1], 'app:k1')
    assert.deepEqual(fake.commands[0]!.slice(3), ['NX', 'PX', '1500'])
  })

  test('a claim that loses reads the record with GET', async () => {
    const record = { v: 1, state: 'in-flight', fingerprint: 'fp', token: 't' }
    const fake = fakeNodeRedis(args => (args[0] === 'GET' ? JSON.stringify(record) : null))
    const store = new RedisStore(fake.client)
    assert.deepEqual(await store.claim('k1', 'other', 60_000), {
      outcome: 'in-flight',
      fingerprint: 'fp',
    })
    assert.deepEqual(
      fake.commands.map(c => c[0]),
      ['SET', 'GET'],
    )
  })

  test('a claim reads a completed record of another language', async () => {
    // The value that the Go, Ruby and C# stores write.
    const value =
      '{"v":1,"state":"completed","fingerprint":"fp","token":"t","response":{"status":201,"headers":[["location","/orders/41"],["link","</a>"],["link","</b>"]],"body":"AP+AJw=="}}'
    const fake = fakeIoredis(args => (args[0] === 'GET' ? value : null))
    const claim = await new RedisStore(fake.client).claim('k1', 'fp', 60_000)
    assert.equal(claim.outcome, 'completed')
    assert.ok(claim.outcome === 'completed')
    assert.equal(claim.fingerprint, 'fp')
    assert.equal(claim.response.status, 201)
    assert.deepEqual(claim.response.headers, [
      ['location', '/orders/41'],
      ['link', '</a>'],
      ['link', '</b>'],
    ])
    assert.deepEqual([...claim.response.body], [0x00, 0xff, 0x80, 0x27])
  })

  test('a claim reads a value that the client gives as bytes', async () => {
    const value = new TextEncoder().encode(
      '{"v":1,"state":"in-flight","fingerprint":"fp","token":"t"}',
    )
    const fake = fakeNodeRedis(args => (args[0] === 'GET' ? value : null))
    assert.deepEqual(await new RedisStore(fake.client).claim('k1', 'fp', 60_000), {
      outcome: 'in-flight',
      fingerprint: 'fp',
    })
  })

  test('a record of another version is an error', async () => {
    const fake = fakeNodeRedis(args =>
      args[0] === 'GET' ? '{"v":2,"state":"in-flight","fingerprint":"fp","token":"t"}' : null,
    )
    await assert.rejects(new RedisStore(fake.client).claim('k1', 'fp', 60_000), /version 2/)
  })

  test('a claim tries again when the record goes away between SET and GET', async () => {
    let sets = 0
    const fake = fakeNodeRedis(args => {
      if (args[0] === 'SET') return ++sets < 3 ? null : 'OK'
      return null
    })
    assert.equal((await new RedisStore(fake.client).claim('k1', 'fp', 60_000)).outcome, 'claimed')
    assert.deepEqual(
      fake.commands.map(c => c[0]),
      ['SET', 'GET', 'SET', 'GET', 'SET'],
    )
  })

  test('complete runs a Lua script by its SHA-1, and loads it on NOSCRIPT', async () => {
    const fake = fakeNodeRedis(args => {
      if (args[0] === 'EVALSHA') throw new Error('NOSCRIPT No matching script. Please use EVAL.')
      return 1
    })
    await new RedisStore(fake.client).complete('k1', 'token', response, 86_400_000)
    const [evalsha, evaluate] = fake.commands
    assert.equal(evalsha![0], 'EVALSHA')
    assert.equal(evaluate![0], 'EVAL')
    assert.equal(evalsha![1], sha1(evaluate![1]!))
    assert.deepEqual(evaluate!.slice(2), [
      '1',
      'idempotency:k1',
      'token',
      '{"status":201,"headers":[["location","/orders/41"]],"body":"e30="}',
      '86400000',
    ])
  })

  test('release runs its own Lua script with the token', async () => {
    const fake = fakeIoredis(() => 0)
    await new RedisStore(fake.client).release('k1', 'token')
    assert.equal(fake.commands.length, 1)
    assert.equal(fake.commands[0]![0], 'EVALSHA')
    assert.deepEqual(fake.commands[0]!.slice(2), ['1', 'idempotency:k1', 'token'])
  })

  test('another error of a script goes to the caller', async () => {
    const fake = fakeNodeRedis(() => {
      throw new Error('ERR connection lost')
    })
    await assert.rejects(new RedisStore(fake.client).release('k1', 'token'), /connection lost/)
  })

  test('a value that is not a client is a TypeError', () => {
    assert.throws(() => new RedisStore({} as never), TypeError)
  })
})

/** Deletes each key under a prefix. */
async function deleteKeys(client: ReturnType<typeof createClient>, prefix: string) {
  for await (const keys of client.scanIterator({ MATCH: `${prefix}*`, COUNT: 1_000 }))
    if (keys.length > 0) await client.del(keys)
}

const prefix = () => `fw-idem-test:${crypto.randomUUID()}:`

storeSuite('RedisStore on node-redis: the store suite', {
  skip,
  async open() {
    const keys = prefix()
    const [one, two] = await Promise.all([
      createClient({ url: REDIS_URL }).connect(),
      createClient({ url: REDIS_URL }).connect(),
    ])
    return {
      stores: [new RedisStore(one, { prefix: keys }), new RedisStore(two, { prefix: keys })],
      advance: realAdvance,
      exactClock: false,
      async close() {
        await deleteKeys(one, keys)
        await Promise.all([one.close(), two.close()])
      },
    }
  },
})

storeSuite('RedisStore on ioredis: the store suite', {
  skip,
  async open() {
    const keys = prefix()
    const one = new Redis(REDIS_URL!)
    const two = new Redis(REDIS_URL!)
    const cleaner = await createClient({ url: REDIS_URL }).connect()
    return {
      stores: [new RedisStore(one, { prefix: keys }), new RedisStore(two, { prefix: keys })],
      advance: realAdvance,
      exactClock: false,
      async close() {
        await deleteKeys(cleaner, keys)
        await cleaner.close()
        one.disconnect()
        two.disconnect()
      },
    }
  },
})

describe('RedisStore on a Redis server', { skip }, () => {
  test('node-redis and ioredis share the records, in the shape of the other languages', async () => {
    const keys = prefix()
    const nodeRedis = await createClient({ url: REDIS_URL }).connect()
    const ioredis = new Redis(REDIS_URL!)
    try {
      const a = new RedisStore(nodeRedis, { prefix: keys })
      const b = new RedisStore(ioredis, { prefix: keys })
      const key = newKey()
      const claim = await a.claim(key, 'f'.repeat(64), 60_000)
      assert.ok(claim.outcome === 'claimed')
      assert.deepEqual(await b.claim(key, 'f'.repeat(64), 60_000), {
        outcome: 'in-flight',
        fingerprint: 'f'.repeat(64),
      })
      await a.complete(key, claim.token, response, 60_000)
      const raw = JSON.parse((await nodeRedis.get(`${keys}${key}`)) ?? 'null') as unknown
      assert.deepEqual(raw, {
        v: 1,
        state: 'completed',
        fingerprint: 'f'.repeat(64),
        token: claim.token,
        response: { status: 201, headers: [['location', '/orders/41']], body: 'e30=' },
      })
      const ttl = await nodeRedis.pTTL(`${keys}${key}`)
      assert.ok(ttl > 50_000 && ttl <= 60_000, `the record expires in the ttl, not ${ttl} ms`)
      const replay = await b.claim(key, 'f'.repeat(64), 60_000)
      assert.equal(replay.outcome, 'completed')
      await deleteKeys(nodeRedis, keys)
    } finally {
      await nodeRedis.close()
      ioredis.disconnect()
    }
  })
})
