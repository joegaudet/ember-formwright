import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { createClient } from 'redis'
import pg from 'pg'
import mysql from 'mysql2/promise'
import { conformanceStore } from './conformance/stores.ts'

const REDIS_URL = process.env.FW_IDEM_REDIS_URL
const POSTGRES_URL = process.env.FW_IDEM_POSTGRES_URL
const MYSQL_URL = process.env.FW_IDEM_MYSQL_URL

describe('the store of a conformance app', () => {
  test('a memory store has no namespace', async () => {
    const opened = await conformanceStore('memory')
    assert.equal(opened.namespace, '')
    await opened.close()
  })

  for (const kind of ['node-redis', 'ioredis'] as const) {
    test(
      `a ${kind} store deletes its keys when it closes`,
      { skip: REDIS_URL ? false : 'FW_IDEM_REDIS_URL is not set' },
      async t => {
        const opened = await conformanceStore(kind)
        t.after(() => opened.close())
        assert.match(opened.namespace, /^idempotency:node-conformance:[0-9a-f]{8}:$/)
        assert.equal((await opened.store.claim('k1', 'fp', 60_000)).outcome, 'claimed')
        const client = await createClient({ url: REDIS_URL }).connect()
        try {
          assert.equal(await client.exists(`${opened.namespace}k1`), 1)
          await opened.close()
          assert.equal(await client.exists(`${opened.namespace}k1`), 0)
        } finally {
          await client.close()
        }
      },
    )
  }

  test(
    'a pg store has its own table, and drops it when it closes',
    { skip: POSTGRES_URL ? false : 'FW_IDEM_POSTGRES_URL is not set' },
    async t => {
      const opened = await conformanceStore('pg')
      t.after(() => opened.close())
      assert.match(opened.namespace, /^idempotency_conformance_[0-9a-f]{8}$/)
      assert.equal((await opened.store.claim('k1', 'fp', 60_000)).outcome, 'claimed')
      const pool = new pg.Pool({ connectionString: POSTGRES_URL, max: 1 })
      const exists = async () =>
        (await pool.query('SELECT to_regclass($1) AS t', [opened.namespace])).rows[0].t !== null
      try {
        assert.equal(await exists(), true)
        await opened.close()
        assert.equal(await exists(), false)
      } finally {
        await pool.end()
      }
    },
  )

  test(
    'a mysql2 store has its own table, and drops it when it closes',
    { skip: MYSQL_URL ? false : 'FW_IDEM_MYSQL_URL is not set' },
    async t => {
      const opened = await conformanceStore('mysql2')
      t.after(() => opened.close())
      assert.match(opened.namespace, /^idempotency_conformance_[0-9a-f]{8}$/)
      assert.equal((await opened.store.claim('k1', 'fp', 60_000)).outcome, 'claimed')
      const pool = mysql.createPool({ uri: MYSQL_URL, connectionLimit: 1 })
      const exists = async () => {
        const [rows] = await pool.query(
          'SELECT count(*) AS n FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = ?',
          [opened.namespace],
        )
        return Number((rows as Array<{ n: number }>)[0]!.n) === 1
      }
      try {
        assert.equal(await exists(), true)
        await opened.close()
        assert.equal(await exists(), false)
      } finally {
        await pool.end()
      }
    },
  )
})

describe('a conformance app on a Redis store', () => {
  test(
    'deletes its keys when it stops on SIGTERM',
    { skip: REDIS_URL ? false : 'FW_IDEM_REDIS_URL is not set' },
    async t => {
      const file = fileURLToPath(new URL('./conformance/hono.ts', import.meta.url))
      const app = spawn(process.execPath, [file, '0', 'node-redis'], {
        stdio: ['ignore', 'pipe', 'inherit'],
      })
      t.after(() => app.kill('SIGKILL'))
      const [line] = (await once(createInterface({ input: app.stdout }), 'line')) as [string]
      const [, url, namespace] = /listens on ([^,\s]+), with the node-redis store in (\S+)$/.exec(
        line,
      ) ?? ['', '', '']
      assert.match(namespace!, /^idempotency:node-conformance:/)
      const response = await fetch(`${url}/orders`, {
        method: 'POST',
        headers: { 'Idempotency-Key': 'conformance-store-sigterm', 'Content-Type': 'text/plain' },
        body: 'one',
      })
      assert.equal(response.ok, true)
      const client = await createClient({ url: REDIS_URL }).connect()
      t.after(() => client.close())
      const count = async () => {
        let keys = 0
        for await (const page of client.scanIterator({ MATCH: `${namespace}*`, COUNT: 1_000 }))
          keys += page.length
        return keys
      }
      assert.equal(await count(), 1)
      const exit = once(app, 'exit')
      app.kill('SIGTERM')
      assert.deepEqual(await exit, [0, null])
      assert.equal(await count(), 0)
    },
  )
})
