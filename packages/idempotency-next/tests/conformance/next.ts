// The conformance app as Next.js route handlers (`app/[...path]/route.ts` exports each method),
// served on Node as `next start` serves them, for `pnpm conformance`:
//
//   FW_IDEM_PROFILE=default node packages/idempotency-next/tests/conformance/next.ts 4302
import { MemoryStore } from '@ember-formwright/idempotency'
import { createIdempotency } from '../../src/index.ts'
import {
  PROFILE_OPTIONS,
  conformanceHandler,
  profileFrom,
  serveFetch,
} from '../../../idempotency-conformance/src/app.ts'
import type { Profile, Served } from '../../../idempotency-conformance/src/app.ts'

/**
 * The route module: one handler for each method.
 *
 * @param profile - The options of the middleware.
 */
export function routeModule(profile: Profile) {
  const idempotent = createIdempotency({
    ...PROFILE_OPTIONS[profile],
    store: new MemoryStore(),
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
 */
export function serve(port: number, profile: Profile): Promise<Served> {
  const routes: Record<string, (request: Request) => Promise<Response>> = routeModule(profile)
  return serveFetch(request => {
    const route = routes[request.method]
    return route ? route(request) : new Response(null, { status: 405 })
  }, port)
}

if (import.meta.main) {
  const served = await serve(
    Number(process.argv[2] ?? 4302),
    profileFrom(process.env.FW_IDEM_PROFILE),
  )
  console.log(`The Next.js conformance app listens on ${served.url}`)
}
