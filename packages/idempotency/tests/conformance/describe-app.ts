// Runs the conformance suite in this process against a Node conformance app, with each profile
// and each store kind. `pnpm conformance` runs the same suite against each app of servers.d,
// each in its own process.
import { after, before, describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { PROFILES } from '../../../idempotency-conformance/src/app.ts'
import type { Profile, Served } from '../../../idempotency-conformance/src/app.ts'
import { runCases } from '../../../idempotency-conformance/src/runner.ts'
import type { IdempotencyStore } from '../../src/index.ts'
import { STORE_VARIABLES, conformanceStore } from './stores.ts'
import type { ConformanceStore, StoreKind } from './stores.ts'

/**
 * Describes the suite against an app. A kind whose variable is not set is skipped.
 *
 * @param app - The name of the app in the output.
 * @param kinds - The store kinds to run.
 * @param serve - Serves the app on a port with a profile and a store.
 */
export function describeApp(
  app: string,
  kinds: readonly StoreKind[],
  serve: (port: number, profile: Profile, store: IdempotencyStore) => Promise<Served>,
): void {
  for (const kind of kinds) {
    const variable = STORE_VARIABLES[kind]
    const skip = variable && !process.env[variable] ? `${variable} is not set` : false
    for (const profile of PROFILES) {
      describe(`the ${app} conformance app, ${kind} store, ${profile} profile`, { skip }, () => {
        let opened: ConformanceStore
        let served: Served
        let claims = 0
        before(async () => {
          opened = await conformanceStore(kind)
          const { store } = opened
          served = await serve(0, profile, {
            claim: (...args) => {
              claims++
              return store.claim(...args)
            },
            complete: (...args) => store.complete(...args),
            release: (...args) => store.release(...args),
          })
        })
        after(async () => {
          await served?.close()
          await opened?.close()
        })

        test('each case passes, and the app uses the store', async () => {
          const failed = (await runCases(served.url, profile)).filter(r => r.error)
          assert.deepEqual(failed, [])
          assert.ok(claims > 0, `the app claims with the ${kind} store`)
        })
      })
    }
  }
}
