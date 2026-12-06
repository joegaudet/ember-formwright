// The conformance app as Next.js route handlers (`app/[...path]/route.ts` exports each method),
// served on Node as `next start` serves them, for `pnpm conformance`. The second argument is the
// store: memory (the default), ioredis (FW_IDEM_REDIS_URL) or mysql2 (FW_IDEM_MYSQL_URL).
//
//   FW_IDEM_PROFILE=default node packages/idempotency-next/tests/conformance/next.ts 4302
//   FW_IDEM_PROFILE=default node packages/idempotency-next/tests/conformance/next.ts 4402 ioredis
import { MemoryStore } from '@ember-formwright/idempotency'
import type { IdempotencyStore } from '@ember-formwright/idempotency'
import { createIdempotency } from '../../src/index.ts'
import {
  PROFILE_OPTIONS,
  conformanceHandler,
  profileFrom,
  serveFetch,
} from '../../../idempotency-conformance/src/app.ts'
import type { Profile, Served } from '../../../idempotency-conformance/src/app.ts'
import {
  conformanceStore,
  listening,
  stopOnSignal,
  storeKindFrom,
} from '../../../idempotency/tests/conformance/stores.ts'

/**
 * The route module: one handler for each method.
 *
 * @param profile - The options of the middleware.
 * @param store - The store. The default is a new memory store.
 */
export function routeModule(profile: Profile, store: IdempotencyStore = new MemoryStore()) {
  const idempotent = createIdempotency({
    ...PROFILE_OPTIONS[profile],
    store,
    scope: request => request.headers.get('x-user'),
    onEvent: () => undefined,
  })
  const handler = conformanceHandler()
  const route = idempotent((request: Request) => handler(request))
  return { GET: route, POST: route, PATCH: route, PUT: route, DELETE: route }
}

/**
 * Serves the route module on Node.
 *
 * @param port - The port. 0 picks a free port.
 * @param profile - The options of the middleware.
 * @param store - The store. The default is a new memory store.
 */
export function serve(port: number, profile: Profile, store?: IdempotencyStore): Promise<Served> {
  const routes: Record<string, (request: Request) => Promise<Response>> = routeModule(
    profile,
    store,
  )
  return serveFetch(request => {
    const route = routes[request.method]
    return route ? route(request) : new Response(null, { status: 405 })
  }, port)
}

if (import.meta.main) {
  const kind = storeKindFrom(process.argv[3])
  const opened = await conformanceStore(kind)
  const served = await serve(
    Number(process.argv[2] ?? 4302),
    profileFrom(process.env.FW_IDEM_PROFILE),
    opened.store,
  )
  stopOnSignal(served, opened)
  console.log(listening('Next.js', served.url, kind, opened))
}
