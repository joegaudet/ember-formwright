// The conformance app on Hono, for `pnpm conformance`. The second argument is the store:
// memory (the default), node-redis (FW_IDEM_REDIS_URL) or pg (FW_IDEM_POSTGRES_URL).
//
//   FW_IDEM_PROFILE=default node packages/idempotency/tests/conformance/hono.ts 4301
//   FW_IDEM_PROFILE=default node packages/idempotency/tests/conformance/hono.ts 4401 node-redis
import { Hono } from 'hono'
import { MemoryStore, idempotency } from '../../src/index.ts'
import type { IdempotencyStore } from '../../src/index.ts'
import {
  PROFILE_OPTIONS,
  conformanceHandler,
  profileFrom,
  serveFetch,
} from '../../../idempotency-conformance/src/app.ts'
import type { Profile, Served } from '../../../idempotency-conformance/src/app.ts'
import { conformanceStore, listening, stopOnSignal, storeKindFrom } from './stores.ts'

/**
 * The Hono app with the middleware and the conformance handler.
 *
 * @param profile - The options of the middleware.
 * @param store - The store. The default is a new memory store.
 */
export function honoApp(profile: Profile, store: IdempotencyStore = new MemoryStore()): Hono {
  const handler = conformanceHandler()
  const app = new Hono()
  app.use(
    '*',
    idempotency({
      ...PROFILE_OPTIONS[profile],
      store,
      scope: c => c.req.raw.headers.get('x-user'),
      onEvent: () => undefined,
    }),
  )
  app.all('*', c => handler(c.req.raw))
  return app
}

/**
 * Serves the app on Node.
 *
 * @param port - The port. 0 picks a free port.
 * @param profile - The options of the middleware.
 * @param store - The store. The default is a new memory store.
 */
export function serve(port: number, profile: Profile, store?: IdempotencyStore): Promise<Served> {
  return serveFetch(honoApp(profile, store).fetch, port)
}

if (import.meta.main) {
  const kind = storeKindFrom(process.argv[3])
  const opened = await conformanceStore(kind)
  const served = await serve(
    Number(process.argv[2] ?? 4301),
    profileFrom(process.env.FW_IDEM_PROFILE),
    opened.store,
  )
  stopOnSignal(served, opened)
  console.log(listening('Hono', served.url, kind, opened))
}
