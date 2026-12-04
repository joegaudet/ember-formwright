// The conformance app on Hono, for `pnpm conformance`:
//
//   FW_IDEM_PROFILE=default node packages/idempotency/tests/conformance/hono.ts 4301
import { Hono } from 'hono'
import { MemoryStore, idempotency } from '../../src/index.ts'
import {
  PROFILE_OPTIONS,
  conformanceHandler,
  profileFrom,
  serveFetch,
} from '../../../idempotency-conformance/src/app.ts'
import type { Profile, Served } from '../../../idempotency-conformance/src/app.ts'

/**
 * The Hono app with the middleware and the conformance handler.
 *
 * @param profile - The options of the middleware.
 */
export function honoApp(profile: Profile): Hono {
  const handler = conformanceHandler()
  const app = new Hono()
  app.use(
    '*',
    idempotency({
      ...PROFILE_OPTIONS[profile],
      store: new MemoryStore(),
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
 */
export function serve(port: number, profile: Profile): Promise<Served> {
  return serveFetch(honoApp(profile).fetch, port)
}

if (import.meta.main) {
  const served = await serve(
    Number(process.argv[2] ?? 4301),
    profileFrom(process.env.FW_IDEM_PROFILE),
  )
  console.log(`The Hono conformance app listens on ${served.url}`)
}
