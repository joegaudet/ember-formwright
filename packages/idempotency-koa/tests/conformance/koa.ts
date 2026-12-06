// The conformance app on Koa 3 or 2, for `pnpm conformance`:
//
//   FW_IDEM_PROFILE=default node packages/idempotency-koa/tests/conformance/koa.ts 4304
//
// The middleware comes first, as the README says. The handler reads the raw body from the
// stream that the middleware put back.
import type { AddressInfo } from 'node:net'
import Koa from 'koa'
import type { Context } from 'koa'
import { MemoryStore } from '@ember-formwright/idempotency'
import { idempotency } from '../../src/index.ts'
import {
  PROFILE_OPTIONS,
  conformanceHandler,
  fetchRequest,
  profileFrom,
} from '../../../idempotency-conformance/src/app.ts'
import type { Profile, Served } from '../../../idempotency-conformance/src/app.ts'

/**
 * The Koa app with the middleware and the conformance handler.
 *
 * @param profile - The options of the middleware.
 */
export function koaApp(profile: Profile): Koa {
  const handler = conformanceHandler()
  const app = new Koa()
  // An exception of the handler gets the 500 of Koa, with no log line.
  app.silent = true
  app.use(
    idempotency<Context>({
      ...PROFILE_OPTIONS[profile],
      store: new MemoryStore(),
      scope: ctx => ctx.get('x-user'),
      onEvent: () => undefined,
    }),
  )
  app.use(async ctx => {
    const response = await handler(fetchRequest(ctx.req))
    ctx.status = response.status
    for (const [name, value] of response.headers) if (name !== 'set-cookie') ctx.set(name, value)
    ctx.set('Set-Cookie', response.headers.getSetCookie())
    ctx.body = Buffer.from(await response.arrayBuffer())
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
  const server = koaApp(profile).listen(port, '127.0.0.1')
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
    Number(process.argv[2] ?? 4304),
    profileFrom(process.env.FW_IDEM_PROFILE),
  )
  console.log(`The Koa conformance app listens on ${served.url}`)
}
