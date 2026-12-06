import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { conformanceHandler, profileFrom, serveFetch } from '../src/app.ts'
import { BENCH_LIMITS, benchLimit } from '../src/bench.ts'
import { conformanceCases } from '../src/cases.ts'
import { readServers, runCases, startServer } from '../src/runner.ts'
import type { ServerEntry } from '../src/runner.ts'

const root = new URL('../../..', import.meta.url).pathname

describe('servers.d', () => {
  const entries = readServers(new URL('../servers.d', import.meta.url).pathname)

  test('each entry has a name, a URL and a start command', () => {
    assert.ok(entries.length >= 2)
    for (const entry of entries) {
      assert.match(entry.name, /^[a-z0-9-]+$/)
      assert.match(entry.url, /^http:\/\/127\.0\.0\.1:\d+$/)
      assert.ok(entry.start.length > 0)
    }
  })

  test('the names and the ports are unique', () => {
    assert.equal(new Set(entries.map(e => e.name)).size, entries.length)
    assert.equal(new Set(entries.map(e => new URL(e.url).port)).size, entries.length)
  })

  test('a Redis entry adds 100 to the port of its app, and a SQL entry adds 200', () => {
    const port = (entry: ServerEntry) => Number(new URL(entry.url).port)
    for (const [suffix, add, variables] of [
      ['-redis', 100, ['FW_IDEM_REDIS_URL']],
      ['-sql', 200, ['FW_IDEM_POSTGRES_URL', 'FW_IDEM_MYSQL_URL']],
    ] as const) {
      for (const entry of entries.filter(e => e.name.endsWith(suffix))) {
        const base = entries.find(e => e.name === entry.name.slice(0, -suffix.length))
        if (base) assert.equal(port(entry), port(base) + add, entry.name)
        assert.ok(
          entry.requires?.some(name => (variables as readonly string[]).includes(name)),
          `${entry.name} requires ${variables.join(' or ')}`,
        )
      }
    }
  })

  test('the Node store apps exist, and exec the app so that the runner stops it', () => {
    const expected = {
      'hono-redis': ['4401', 'FW_IDEM_REDIS_URL'],
      'hono-sql': ['4501', 'FW_IDEM_POSTGRES_URL'],
      'next-redis': ['4402', 'FW_IDEM_REDIS_URL'],
      'next-sql': ['4502', 'FW_IDEM_MYSQL_URL'],
    }
    for (const [name, [port, variable]] of Object.entries(expected)) {
      const entry = entries.find(e => e.name === name)
      assert.ok(entry, `servers.d has ${name}`)
      assert.equal(new URL(entry.url).port, port)
      assert.deepEqual(entry.requires, [variable])
      assert.match(entry.start, /^exec /)
    }
  })
})

describe('benchLimit', () => {
  test('is 2 ms for an app with no service, and 5 ms for an app on Redis or SQL', () => {
    assert.deepEqual(BENCH_LIMITS, { memory: 2, service: 5 })
    assert.equal(benchLimit({}), 2)
    assert.equal(benchLimit({ requires: [] }), 2)
    assert.equal(benchLimit({ requires: ['SOME_TOKEN'] }), 2)
    assert.equal(benchLimit({ requires: ['FW_IDEM_REDIS_URL'] }), 5)
    assert.equal(benchLimit({ requires: ['FW_IDEM_POSTGRES_URL'] }), 5)
    assert.equal(benchLimit({ requires: ['SOME_TOKEN', 'FW_IDEM_MYSQL_URL'] }), 5)
    assert.equal(benchLimit(undefined), 2)
  })

  test('--bench-limit wins over each default', () => {
    assert.equal(benchLimit({}, 3), 3)
    assert.equal(benchLimit({ requires: ['FW_IDEM_REDIS_URL'] }, 1.5), 1.5)
  })

  test('the limit of each servers.d entry', () => {
    const entries = readServers(new URL('../servers.d', import.meta.url).pathname)
    const limit = (name: string) => benchLimit(entries.find(e => e.name === name))
    assert.equal(limit('hono'), 2)
    assert.equal(limit('hono-redis'), 5)
    assert.equal(limit('next-sql'), 5)
  })
})

/** A free port on 127.0.0.1. */
function freePort(): Promise<number> {
  return new Promise(resolve => {
    const server = createServer()
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo
      server.close(() => resolve(port))
    })
  })
}

describe('startServer', () => {
  const fixture = new URL('fixtures/slow-exit.ts', import.meta.url).pathname

  test('stop waits until each process of the group exits, not only the shell', async () => {
    const port = await freePort()
    // The shell does not exec the app, and the app answers for 700 ms after SIGTERM.
    const entry: ServerEntry = {
      name: 'slow-exit',
      url: `http://127.0.0.1:${port}`,
      start: `node ${fixture} ${port} 700 & wait`,
    }
    const app = await startServer(entry, 'default', root)
    await app.stop()
    await assert.rejects(fetch(`${entry.url}/_conformance/health`), 'the port is closed')
  })

  test('start fails when another process answers on the port', async () => {
    const other = await serveFetch(() => new Response('ok'), 0)
    try {
      const entry: ServerEntry = { name: 'taken', url: other.url, start: 'sleep 5' }
      await assert.rejects(startServer(entry, 'default', root), /in use/)
    } finally {
      await other.close()
    }
  })
})

describe('profileFrom', () => {
  test('reads the two profiles, and default for no value', () => {
    assert.equal(profileFrom(undefined), 'default')
    assert.equal(profileFrom(''), 'default')
    assert.equal(profileFrom('custom'), 'custom')
    assert.throws(() => profileFrom('strict'), /default or custom/)
  })
})

describe('the suite', () => {
  test('each case has a unique name', () => {
    const names = conformanceCases().map(c => c.name)
    assert.equal(new Set(names).size, names.length)
  })

  test('it fails against an app with no middleware', async () => {
    const served = await serveFetch(conformanceHandler(), 0)
    try {
      const results = await runCases(served.url, 'default')
      const failed = results.filter(r => r.error).map(r => r.name)
      assert.ok(failed.length >= 10, `only ${failed.length} cases failed`)
      assert.ok(
        failed.includes('FR-7: a retry gets the saved response, and the handler does not run'),
      )
    } finally {
      await served.close()
    }
  })
})
