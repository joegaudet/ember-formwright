// The conformance suite against the Next.js route handlers, in this process. `pnpm conformance` runs the
// same suite against each app of servers.d, each in its own process.
import { describe, test, after, before } from 'node:test'
import assert from 'node:assert/strict'
import { PROFILES } from '../../idempotency-conformance/src/app.ts'
import type { Served } from '../../idempotency-conformance/src/app.ts'
import { runCases } from '../../idempotency-conformance/src/runner.ts'
import { serve } from './conformance/next.ts'

for (const profile of PROFILES) {
  describe(`the Next.js conformance app, ${profile} profile`, () => {
    let served: Served
    before(async () => (served = await serve(0, profile)))
    after(() => served.close())

    test('each case passes', async () => {
      const failed = (await runCases(served.url, profile)).filter(r => r.error)
      assert.deepEqual(failed, [])
    })
  })
}
