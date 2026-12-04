// The stores of the Node conformance apps: memory, or a Redis or SQL store on the service of
// FW_IDEM_REDIS_URL, FW_IDEM_POSTGRES_URL or FW_IDEM_MYSQL_URL. The Hono app and the Next.js app
// take the kind as their second argument:
//
//   node packages/idempotency/tests/conformance/hono.ts 4401 node-redis
import { MemoryStore, RedisStore, SqlStore } from '../../src/index.ts'
import type { IdempotencyStore } from '../../src/index.ts'

/** The kinds of store, by client. */
export const STORE_KINDS = ['memory', 'node-redis', 'ioredis', 'pg', 'mysql2'] as const

/** A kind of store of a conformance app. */
export type StoreKind = (typeof STORE_KINDS)[number]

/** The variable that each kind needs. */
export const STORE_VARIABLES: Readonly<Record<StoreKind, string | undefined>> = {
  memory: undefined,
  'node-redis': 'FW_IDEM_REDIS_URL',
  ioredis: 'FW_IDEM_REDIS_URL',
  pg: 'FW_IDEM_POSTGRES_URL',
  mysql2: 'FW_IDEM_MYSQL_URL',
}

/**
 * The kind of store from an argument.
 *
 * @param value - The argument. The default is `memory`.
 * @returns The kind.
 */
export function storeKindFrom(value: string | undefined): StoreKind {
  const kind = STORE_KINDS.find(k => k === (value ?? 'memory'))
  if (!kind) throw new Error(`The store must be one of ${STORE_KINDS.join(', ')}, not ${value}.`)
  return kind
}

/** A store of a conformance app, and the call that closes its client. */
export interface ConformanceStore {
  /** The store. */
  readonly store: IdempotencyStore
  /** The key prefix of a Redis store, the table of a SQL store, or empty for memory. */
  readonly namespace: string
  /**
   * Deletes the keys or the table of the store, then closes its client. A second call does
   * nothing.
   */
  close(): Promise<void>
}

/** A `close` that runs one time only. */
function once(close: () => Promise<void>): () => Promise<void> {
  let closing: Promise<void> | undefined
  return () => (closing ??= close())
}

/**
 * Stops an app on SIGTERM or SIGINT: closes the server, then the store, then exits. So the store
 * deletes its keys or its table when the conformance runner stops the app.
 *
 * @param served - The server of the app.
 * @param opened - The store of the app.
 */
export function stopOnSignal(served: { close(): Promise<void> }, opened: ConformanceStore): void {
  const stop = () => {
    served
      .close()
      .then(() => opened.close())
      .then(
        () => process.exit(0),
        (error: unknown) => {
          console.error(error)
          process.exit(1)
        },
      )
  }
  process.once('SIGTERM', stop)
  process.once('SIGINT', stop)
}

/**
 * The line that an app writes when it listens.
 *
 * @param app - The name of the app.
 * @param url - The URL of the app.
 * @param kind - The kind of store.
 * @param opened - The store.
 * @returns The line.
 */
export function listening(
  app: string,
  url: string,
  kind: StoreKind,
  opened: ConformanceStore,
): string {
  const where = opened.namespace ? ` in ${opened.namespace}` : ''
  return `The ${app} conformance app listens on ${url}, with the ${kind} store${where}`
}

function url(kind: StoreKind): string {
  const name = STORE_VARIABLES[kind]
  const value = name && process.env[name]
  if (!value) throw new Error(`The ${kind} store needs ${name}.`)
  return value
}

/**
 * Makes the store of a conformance app. Each run has its own namespace, so that two runs share
 * no record: a Redis store gets a random key prefix, and a SQL store makes its own table
 * `idempotency_conformance_<random>`. `close` deletes the keys or drops the table, so a run
 * leaves nothing on the service.
 *
 * @param kind - The kind of store.
 * @returns The store, its namespace and its `close`.
 */
export async function conformanceStore(kind: StoreKind): Promise<ConformanceStore> {
  const run = crypto.randomUUID().slice(0, 8)
  const prefix = `idempotency:node-conformance:${run}:`
  const table = `idempotency_conformance_${run}`
  switch (kind) {
    case 'memory':
      return { store: new MemoryStore(), namespace: '', close: () => Promise.resolve() }
    case 'node-redis': {
      const { createClient } = await import('redis')
      const client = await createClient({ url: url(kind) }).connect()
      return {
        store: new RedisStore(client, { prefix }),
        namespace: prefix,
        close: once(async () => {
          for await (const keys of client.scanIterator({ MATCH: `${prefix}*`, COUNT: 1_000 }))
            if (keys.length > 0) await client.del(keys)
          await client.close()
        }),
      }
    }
    case 'ioredis': {
      const { Redis } = await import('ioredis')
      const client = new Redis(url(kind))
      return {
        store: new RedisStore(client, { prefix }),
        namespace: prefix,
        close: once(async () => {
          let cursor = '0'
          do {
            const [next, keys] = await client.scan(cursor, 'MATCH', `${prefix}*`, 'COUNT', 1_000)
            if (keys.length > 0) await client.del(...keys)
            cursor = next
          } while (cursor !== '0')
          await client.quit()
        }),
      }
    }
    case 'pg': {
      const { default: pg } = await import('pg')
      // The Postgres of a CI host is shared, so the pool is small.
      const pool = new pg.Pool({ connectionString: url(kind), max: 8 })
      const store = new SqlStore(pool, { table })
      await store.createTable()
      return {
        store,
        namespace: table,
        close: once(async () => {
          await pool.query(`DROP TABLE IF EXISTS ${table}`)
          await pool.end()
        }),
      }
    }
    case 'mysql2': {
      const { default: mysql } = await import('mysql2/promise')
      const pool = mysql.createPool({ uri: url(kind), connectionLimit: 8 })
      const store = new SqlStore(pool, { table })
      await store.createTable()
      return {
        store,
        namespace: table,
        close: once(async () => {
          await pool.execute(`DROP TABLE IF EXISTS ${table}`)
          await pool.end()
        }),
      }
    }
  }
}
