import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { conformanceHandler, profileFrom, serveFetch } from '../src/app.ts'
import { conformanceCases } from '../src/cases.ts'
import { readServers, runCases } from '../src/runner.ts'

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
