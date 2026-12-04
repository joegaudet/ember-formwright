import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import pg from 'pg'
import mysql from 'mysql2/promise'
import { SqlStore, sqlSchema } from '../src/index.ts'
import type { SavedResponse } from '../src/index.ts'
import { fakeClock, newKey, storeSuite } from './store-suite.ts'

const POSTGRES_URL = process.env.FW_IDEM_POSTGRES_URL
const MYSQL_URL = process.env.FW_IDEM_MYSQL_URL

const response: SavedResponse = {
  status: 201,
  headers: [['location', '/orders/41']],
  body: new Uint8Array([0, 255]),
}

/** The column lines of a CREATE TABLE statement, with no comment and one space between words. */
function columns(ddl: string): string[] {
  const body = /CREATE TABLE[^(]*\(([\s\S]*?)\n\);?/.exec(ddl)?.[1] ?? ''
  return body
    .split('\n')
    .map(line => line.replace(/--.*$/, '').trim().replace(/\s+/g, ' ').replace(/,$/, ''))
    .filter(line => line.length > 0 && !line.startsWith('INDEX'))
}

describe('sqlSchema', () => {
  test('the Postgres table has the columns of the Go store, so that two languages can share it', () => {
    const go = readFileSync(
      new URL('../../../go/idempotency/sqlstore/schema/postgres.sql', import.meta.url),
      'utf8',
    )
    assert.deepEqual(columns(sqlSchema('postgres')), columns(go))
    assert.match(sqlSchema('postgres'), /CREATE TABLE IF NOT EXISTS idempotency_records \(/)
    assert.match(
      sqlSchema('postgres'),
      /CREATE INDEX IF NOT EXISTS idempotency_records_expires_at ON idempotency_records \(expires_at\);/,
    )
  })

  test('the MySQL table has the same columns, with MySQL types', () => {
    assert.deepEqual(columns(sqlSchema('mysql')), [
      'store_key char(64) NOT NULL PRIMARY KEY',
      'fingerprint char(64) NOT NULL',
      'state varchar(16) NOT NULL',
      'token varchar(64) NOT NULL',
      'status integer NULL',
      'headers text NOT NULL',
      'body longblob NULL',
      'expires_at bigint NOT NULL',
    ])
    assert.match(sqlSchema('mysql'), /INDEX idempotency_records_expires_at \(expires_at\)/)
  })

  test('another table name changes the table and the index', () => {
    const ddl = sqlSchema('postgres', 'app.idem')
    assert.match(ddl, /CREATE TABLE IF NOT EXISTS app\.idem \(/)
    assert.match(ddl, /CREATE INDEX IF NOT EXISTS idem_expires_at ON app\.idem \(expires_at\)/)
  })

  test('a table name that is not an identifier is an error', () => {
    assert.throws(() => sqlSchema('postgres', 'idem; DROP TABLE users'), /not a table name/)
    assert.throws(() => new SqlStore(fakePg().client, { table: 'a b' }), /not a table name/)
  })
})

/** A fake pg pool: it records each query and answers with `reply`. */
function fakePg(
  reply: (text: string) => { rows: unknown[]; rowCount: number | null } = () => ({
    rows: [],
    rowCount: 1,
  }),
) {
  const queries: Array<{ text: string; values: unknown[] }> = []
  return {
    queries,
    client: {
      query: (text: string, values: unknown[] = []) => {
        queries.push({ text, values })
        return Promise.resolve(reply(text))
      },
    },
  }
}

/** A fake mysql2/promise pool: `execute` answers `[result, fields]`. */
function fakeMysql(reply: (sql: string) => unknown) {
  const queries: Array<{ sql: string; values: unknown[] }> = []
  return {
    queries,
    client: {
      execute: (sql: string, values: unknown[] = []) => {
        queries.push({ sql, values })
        return Promise.resolve([reply(sql), []] as [unknown, unknown])
      },
    },
  }
}

describe('SqlStore with a fake client', () => {
  test('a pg claim is one INSERT … ON CONFLICT DO UPDATE … WHERE the record expired', async () => {
    const fake = fakePg()
    const store = new SqlStore(fake.client, { now: () => 1_000 })
    const claim = await store.claim('k1', 'fp', 60_000)
    assert.equal(claim.outcome, 'claimed')
    assert.equal(fake.queries.length, 1)
    const { text, values } = fake.queries[0]!
    assert.match(text, /^INSERT INTO idempotency_records AS r /)
    assert.match(text, /ON CONFLICT \(store_key\) DO UPDATE SET/)
    assert.match(text, /WHERE r\.expires_at < \$5$/)
    assert.ok(claim.outcome === 'claimed')
    assert.deepEqual(values, ['k1', 'fp', claim.token, 61_000, 1_000])
  })

  test('a pg claim that loses reads the row', async () => {
    const fake = fakePg(text =>
      text.startsWith('SELECT')
        ? {
            rows: [
              {
                state: 'completed',
                fingerprint: 'fp',
                status: 201,
                headers: '[["location","/orders/41"]]',
                body: new Uint8Array([0, 255]),
                expires_at: '90000',
              },
            ],
            rowCount: 1,
          }
        : { rows: [], rowCount: 0 },
    )
    const claim = await new SqlStore(fake.client, { now: () => 1_000 }).claim('k1', 'fp', 60_000)
    assert.deepEqual(claim, { outcome: 'completed', fingerprint: 'fp', response })
  })

  test('a mysql2 claim is an INSERT IGNORE, then a read of the live row', async () => {
    const live = { state: 'in-flight', fingerprint: 'fp', headers: '[]', expires_at: 61_000 }
    const fake = fakeMysql(sql => (sql.startsWith('SELECT') ? [live] : { affectedRows: 0 }))
    const store = new SqlStore(fake.client, { now: () => 1_000 })
    assert.deepEqual(await store.claim('k1', 'fp', 60_000), {
      outcome: 'in-flight',
      fingerprint: 'fp',
    })
    const [insert, select, ...more] = fake.queries
    assert.match(insert!.sql, /^INSERT IGNORE INTO idempotency_records /)
    assert.deepEqual(insert!.values.slice(0, 2), ['k1', 'fp'])
    assert.match(select!.sql, /^SELECT .* FROM idempotency_records WHERE store_key = \?$/)
    assert.deepEqual(more, [])
  })

  test('a mysql2 claim takes over an expired row with one conditional UPDATE', async () => {
    const expired = { state: 'completed', fingerprint: 'old', headers: '[]', expires_at: 999 }
    const fake = fakeMysql(sql => {
      if (sql.startsWith('SELECT')) return [expired]
      return { affectedRows: sql.startsWith('UPDATE') ? 1 : 0 }
    })
    const claim = await new SqlStore(fake.client, { now: () => 1_000 }).claim('k1', 'fp', 60_000)
    assert.equal(claim.outcome, 'claimed')
    const update = fake.queries[2]!
    assert.match(
      update.sql,
      /^UPDATE idempotency_records SET .* WHERE store_key = \? AND expires_at < \?$/,
    )
    assert.ok(claim.outcome === 'claimed')
    assert.deepEqual(update.values, ['fp', claim.token, 61_000, 'k1', 1_000])
  })

  test('complete and release compare the state and the token', async () => {
    const fake = fakePg()
    const store = new SqlStore(fake.client, { now: () => 1_000 })
    await store.complete('k1', 'token', response, 5_000)
    await store.release('k1', 'token')
    const [complete, release] = fake.queries
    assert.match(complete!.text, /WHERE store_key = \$5 AND state = 'in-flight' AND token = \$6$/)
    assert.deepEqual(complete!.values, [
      201,
      '[["location","/orders/41"]]',
      response.body,
      6_000,
      'k1',
      'token',
    ])
    assert.match(
      release!.text,
      /^DELETE FROM idempotency_records WHERE store_key = \$1 AND state = 'in-flight' AND token = \$2$/,
    )
  })

  test('a value that is not a client is a TypeError', () => {
    assert.throws(() => new SqlStore({} as never), TypeError)
  })
})

/** A random table name, so that each run has its own table. */
const tableName = () => `fw_idem_test_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`

storeSuite('SqlStore on pg: the store suite', {
  skip: POSTGRES_URL ? false : 'FW_IDEM_POSTGRES_URL is not set',
  async open() {
    const table = tableName()
    const clock = fakeClock()
    // Two pools are two processes. The Postgres of a CI host is shared, so each pool is small.
    const pools = [1, 2].map(() => new pg.Pool({ connectionString: POSTGRES_URL, max: 4 }))
    const [one, two] = pools.map(pool => new SqlStore(pool, { table, now: clock.now })) as [
      SqlStore,
      SqlStore,
    ]
    await one.createTable()
    return {
      stores: [one, two],
      advance: clock.advance,
      exactClock: true,
      async close() {
        await pools[0]!.query(`DROP TABLE IF EXISTS ${table}`)
        await Promise.all(pools.map(pool => pool.end()))
      },
    }
  },
})

storeSuite('SqlStore on mysql2: the store suite', {
  skip: MYSQL_URL ? false : 'FW_IDEM_MYSQL_URL is not set',
  async open() {
    const table = tableName()
    const clock = fakeClock()
    const pools = [1, 2].map(() => mysql.createPool({ uri: MYSQL_URL, connectionLimit: 4 }))
    const [one, two] = pools.map(pool => new SqlStore(pool, { table, now: clock.now })) as [
      SqlStore,
      SqlStore,
    ]
    await one.createTable()
    return {
      stores: [one, two],
      advance: clock.advance,
      exactClock: true,
      async close() {
        await pools[0]!.execute(`DROP TABLE IF EXISTS ${table}`)
        await Promise.all(pools.map(pool => pool.end()))
      },
    }
  },
})

interface Database {
  readonly name: string
  readonly url: string | undefined
  open(url: string): {
    store: (table: string, now: () => number) => SqlStore
    close(): Promise<void>
    count(table: string): Promise<number>
    drop(table: string): Promise<void>
  }
}

const databases: Database[] = [
  {
    name: 'pg',
    url: POSTGRES_URL,
    open(url) {
      const pool = new pg.Pool({ connectionString: url, max: 2 })
      return {
        store: (table, now) => new SqlStore(pool, { table, now }),
        close: () => pool.end(),
        async count(table) {
          const result = await pool.query<{ n: string }>(`SELECT count(*) AS n FROM ${table}`)
          return Number(result.rows[0]!.n)
        },
        async drop(table) {
          await pool.query(`DROP TABLE IF EXISTS ${table}`)
        },
      }
    },
  },
  {
    name: 'mysql2',
    url: MYSQL_URL,
    open(url) {
      const pool = mysql.createPool({ uri: url, connectionLimit: 2 })
      return {
        store: (table, now) => new SqlStore(pool, { table, now }),
        close: () => pool.end(),
        async count(table) {
          const [rows] = await pool.query(`SELECT count(*) AS n FROM ${table}`)
          return Number((rows as Array<{ n: number }>)[0]!.n)
        },
        async drop(table) {
          await pool.execute(`DROP TABLE IF EXISTS ${table}`)
        },
      }
    },
  },
]

for (const database of databases) {
  describe(`SqlStore on ${database.name}`, { skip: database.url ? false : 'no URL' }, () => {
    test('createTable can run two times, and deleteExpired deletes only the expired rows', async () => {
      const db = database.open(database.url!)
      const table = tableName()
      const clock = fakeClock()
      try {
        const store = db.store(table, clock.now)
        await store.createTable()
        await store.createTable()
        const done = await store.claim(newKey(), 'fp', 1_000)
        assert.ok(done.outcome === 'claimed')
        await store.claim(newKey(), 'fp', 1_000)
        await store.claim(newKey(), 'fp', 10_000)
        await clock.advance(5_000)
        assert.equal(await store.deleteExpired(), 2)
        assert.equal(await db.count(table), 1)
        assert.equal(await store.deleteExpired(), 0)
      } finally {
        await db.drop(table)
        await db.close()
      }
    })
  })
}
