// The conformance app on Express 5 or 4, for `pnpm conformance`:
//
//   FW_IDEM_PROFILE=default node packages/idempotency-express/tests/conformance/express.ts 4303
//
// The middleware comes first, as the README says. The handler reads the raw body from the
// stream that the middleware put back.
import type { AddressInfo } from 'node:net'
import express from 'express'
import type { Express } from 'express'
import { MemoryStore } from '@ember-formwright/idempotency'
import { idempotency } from '../../src/index.ts'
import {
  PROFILE_OPTIONS,
  conformanceHandler,
  fetchRequest,
  profileFrom,
  sendResponse,
} from '../../../idempotency-conformance/src/app.ts'
import type { Profile, Served } from '../../../idempotency-conformance/src/app.ts'

/**
 * The Express app with the middleware and the conformance handler.
 *
 * @param profile - The options of the middleware.
 */
export function expressApp(profile: Profile): Express {
  const handler = conformanceHandler()
  const app = express()
  app.use(
    idempotency({
      ...PROFILE_OPTIONS[profile],
      store: new MemoryStore(),
      scope: req => req.get('x-user'),
      onEvent: () => undefined,
    }),
  )
  // An exception of the handler goes to the default error handler of Express: a 500. Express 4
  // does not catch the rejection of an async handler, so the handler gives it to next().
  app.use((req, res, next) => {
    handler(fetchRequest(req))
      .then(response => sendResponse(res, response))
      .catch(next)
  })
  return app
}

/**
 * Serves the app.
 *
 * @param port - The port. 0 picks a free port.
 * @param profile - The options of the middleware.
 */
export async function serve(port: number, profile: Profile): Promise<Served> {
  const app = expressApp(profile)
  // The default error handler writes no stack trace for X-Respond-Throw in the test env.
  app.set('env', 'test')
  const server = app.listen(port, '127.0.0.1')
  await new Promise(resolve => server.once('listening', resolve))
  const actual = (server.address() as AddressInfo).port
  return {
    port: actual,
    url: `http://127.0.0.1:${actual}`,
    close: () =>
      new Promise<void>(done => {
        server.closeAllConnections()
        server.close(() => done())
      }),
  }
}

if (import.meta.main) {
  const served = await serve(
    Number(process.argv[2] ?? 4303),
    profileFrom(process.env.FW_IDEM_PROFILE),
  )
  console.log(`The Express conformance app listens on ${served.url}`)
}
