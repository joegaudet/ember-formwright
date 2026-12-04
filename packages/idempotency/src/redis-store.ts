import type { Claim, IdempotencyStore, SavedResponse } from './store.ts'
import { fromBase64, headersOf, milliseconds, newToken, textOf, toBase64 } from './store-codec.ts'

/**
 * A node-redis client: the result of `createClient()` of the `redis` package, or a client with
 * the same `sendCommand`. The store calls only this method.
 */
export interface NodeRedisClientLike {
  /**
   * Sends one command.
   *
   * @param args - The command and its arguments.
   * @returns The reply.
   */
  sendCommand(args: string[]): Promise<unknown>
}

/**
 * An ioredis client: a `Redis` of the `ioredis` package, or a client with the same `call`. The
 * store calls only this method.
 */
export interface IoredisClientLike {
  /**
   * Sends one command.
   *
   * @param command - The command.
   * @param args - Its arguments.
   * @returns The reply.
   */
  call(command: string, args: string[]): Promise<unknown>
}

/** A client that {@link RedisStore} takes: node-redis or ioredis. */
export type RedisClientLike = NodeRedisClientLike | IoredisClientLike

/** The options of {@link RedisStore}. */
export interface RedisStoreOptions {
  /**
   * The prefix of each Redis key. The default is `idempotency:`, as in the Go, Ruby and C#
   * stores.
   */
  readonly prefix?: string
}

/** The version of the record shape. The Go, Ruby and C# stores write the same shape. */
const VERSION = 1

// A claim tries again when the record that stopped its SET goes away before the GET.
const ATTEMPTS = 5

// The scripts of the Go, Ruby and C# stores. They read the record with cjson, and write the
// completed record as text, so that an empty header list stays a JSON array.
// ARGV: the token, the JSON of the response, the ttl in milliseconds.
const COMPLETE = `local value = redis.call('GET', KEYS[1])
if not value then return 0 end
local record = cjson.decode(value)
if record.state ~= 'in-flight' or record.token ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], '{"v":1,"state":"completed","fingerprint":' .. cjson.encode(record.fingerprint) ..
  ',"token":' .. cjson.encode(record.token) .. ',"response":' .. ARGV[2] .. '}', 'PX', ARGV[3])
return 1
`

// ARGV: the token.
const RELEASE = `local value = redis.call('GET', KEYS[1])
if not value then return 0 end
local record = cjson.decode(value)
if record.state ~= 'in-flight' or record.token ~= ARGV[1] then return 0 end
redis.call('DEL', KEYS[1])
return 1
`

const digests = new Map<string, Promise<string>>()

/** The SHA-1 of a script, for EVALSHA. Web Crypto makes it, so the store runs on each runtime. */
function digestOf(script: string): Promise<string> {
  let digest = digests.get(script)
  if (!digest) {
    digest = crypto.subtle
      .digest('SHA-1', new TextEncoder().encode(script))
      .then(hash => Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join(''))
    digests.set(script, digest)
  }
  return digest
}

interface RedisRecord {
  readonly v: number
  readonly state: string
  readonly fingerprint: string
  readonly token: string
  readonly response?: { readonly status: number; readonly headers: unknown; readonly body: string }
}

/**
 * A store in Redis, for an app with more than one process. It takes a client that you make and
 * connect: node-redis or ioredis. The package has no dependency on either.
 *
 * Each record is one string key, `idempotency:<store key>`, with a JSON value. The Go, Ruby
 * and C# stores use the same key and the same value, so apps in those languages can share one
 * Redis:
 *
 * ```json
 * {"v":1,"state":"in-flight","fingerprint":"<hex>","token":"<random>"}
 * {"v":1,"state":"completed","fingerprint":"<hex>","token":"<random>",
 *  "response":{"status":201,"headers":[["location","/orders/41"]],"body":"<base64>"}}
 * ```
 *
 * A claim is one `SET` with `NX` and `PX`. `complete` and `release` are Lua scripts that
 * compare the token. Redis deletes each record when it expires.
 */
export class RedisStore implements IdempotencyStore {
  readonly #send: (args: string[]) => Promise<unknown>
  readonly #prefix: string

  /**
   * @param client - A connected node-redis client, or an ioredis client.
   * @param options - The key prefix.
   */
  constructor(client: RedisClientLike, options: RedisStoreOptions = {}) {
    if ('call' in client && client.call instanceof Function) {
      this.#send = ([command, ...args]) => client.call(command!, args)
    } else if ('sendCommand' in client && client.sendCommand instanceof Function) {
      this.#send = args => client.sendCommand(args)
    } else {
      throw new TypeError('RedisStore needs a node-redis or an ioredis client.')
    }
    this.#prefix = options.prefix ?? 'idempotency:'
  }

  /** {@inheritDoc IdempotencyStore.claim} */
  async claim(storeKey: string, fingerprint: string, lockTimeout: number): Promise<Claim> {
    const key = this.#prefix + storeKey
    const lock = String(milliseconds(lockTimeout))
    for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
      const token = newToken()
      const record = JSON.stringify({ v: VERSION, state: 'in-flight', fingerprint, token })
      const set = await this.#send(['SET', key, record, 'NX', 'PX', lock])
      if (set !== null && set !== undefined) return { outcome: 'claimed', token }
      const value = await this.#send(['GET', key])
      if (value !== null && value !== undefined) return claimOf(textOf(value))
    }
    throw new Error(`RedisStore: the record of ${storeKey} changed ${ATTEMPTS} times in one claim.`)
  }

  /** {@inheritDoc IdempotencyStore.complete} */
  async complete(
    storeKey: string,
    token: string,
    response: SavedResponse,
    ttl: number,
  ): Promise<void> {
    const json = JSON.stringify({
      status: response.status,
      headers: response.headers.map(([name, value]) => [name, value]),
      body: toBase64(response.body),
    })
    await this.#script(COMPLETE, this.#prefix + storeKey, [token, json, String(milliseconds(ttl))])
  }

  /** {@inheritDoc IdempotencyStore.release} */
  async release(storeKey: string, token: string): Promise<void> {
    await this.#script(RELEASE, this.#prefix + storeKey, [token])
  }

  async #script(script: string, key: string, args: string[]): Promise<unknown> {
    try {
      return await this.#send(['EVALSHA', await digestOf(script), '1', key, ...args])
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith('NOSCRIPT')) throw error
      return this.#send(['EVAL', script, '1', key, ...args])
    }
  }
}

function claimOf(value: string): Claim {
  const record = JSON.parse(value) as RedisRecord
  if (record.v !== VERSION) {
    throw new Error(`RedisStore: a record has version ${String(record.v)}, not ${VERSION}.`)
  }
  if (record.state === 'in-flight') return { outcome: 'in-flight', fingerprint: record.fingerprint }
  const response = record.state === 'completed' ? record.response : undefined
  const headers = headersOf(response?.headers)
  if (!response || !headers) {
    throw new Error(`RedisStore: a record has the state ${String(record.state)} and no response.`)
  }
  return {
    outcome: 'completed',
    fingerprint: record.fingerprint,
    response: { status: response.status, headers, body: fromBase64(response.body) },
  }
}
