// The conformance app on Fastify 5 or 4, for `pnpm conformance`:
//
//   FW_IDEM_PROFILE=default node packages/idempotency-fastify/tests/conformance/fastify.ts 4305
//
// The plugin comes before the route, as the README says. One parser reads each body as bytes,
// and the handler returns the Fetch API `Response` of the conformance handler.
import Fastify from 'fastify'
import type { FastifyInstance } from 'fastify'
import { MemoryStore } from '@ember-formwright/idempotency'
import { idempotency } from '../../src/index.ts'
import {
  PROFILE_OPTIONS,
  conformanceHandler,
  fetchRequest,
  profileFrom,
} from '../../../idempotency-conformance/src/app.ts'
import type { Profile, Served } from '../../../idempotency-conformance/src/app.ts'

/** A body limit over each body of the suite, so that the plugin decides on each size. */
const BODY_LIMIT = 64 * 1024 * 1024

/**
 * The Fastify app with the plugin and the conformance handler.
 *
 * @param profile - The options of the plugin.
 */
export async function fastifyApp(profile: Profile): Promise<FastifyInstance> {
  const handler = conformanceHandler()
  const app = Fastify({ bodyLimit: BODY_LIMIT })
  app.removeAllContentTypeParsers()
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_request, body, done) => done(null, body))
  await app.register(idempotency, {
    ...PROFILE_OPTIONS[profile],
    store: new MemoryStore(),
    scope: request => {
      const user = request.headers['x-user']
      return Array.isArray(user) ? user[0] : user
    },
    onEvent: () => undefined,
  })
  // An exception of the handler gets the 500 of Fastify. The app has no logger.
  app.all('/*', async request =>
    handler(
      fetchRequest(request.raw, request.body instanceof Buffer ? request.body : new Uint8Array(0)),
    ),
  )
  return app
}

/**
 * Serves the app.
 *
 * @param port - The port. 0 picks a free port.
 * @param profile - The options of the plugin.
 */
export async function serve(port: number, profile: Profile): Promise<Served> {
  const app = await fastifyApp(profile)
  const url = await app.listen({ port, host: '127.0.0.1' })
  return { port: Number(new URL(url).port), url, close: () => app.close() }
}

if (import.meta.main) {
  const served = await serve(
    Number(process.argv[2] ?? 4305),
    profileFrom(process.env.FW_IDEM_PROFILE),
  )
  console.log(`The Fastify conformance app listens on ${served.url}`)
}
