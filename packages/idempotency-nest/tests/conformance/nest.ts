// The conformance app on NestJS 12 or 11 and the Express platform, for `pnpm conformance`:
//
//   FW_IDEM_PROFILE=default node packages/idempotency-nest/tests/conformance/nest.ts 4306
//
// The app has `rawBody: true`, as the README says, and the JSON and form parsers of Nest with a
// limit over each body of the suite. The handler writes the response with `@Res()`. Node.js
// does not run decorator syntax, so the app calls each decorator as a function.
import { All, Controller, Module, Req, Res } from '@nestjs/common'
import type { INestApplication } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import type { Request, Response } from 'express'
import { MemoryStore } from '@ember-formwright/idempotency'
import { IdempotencyModule } from '../../src/index.ts'
import {
  PROFILE_OPTIONS,
  conformanceHandler,
  fetchRequest,
  profileFrom,
  sendResponse,
} from '../../../idempotency-conformance/src/app.ts'
import type { Profile, Served } from '../../../idempotency-conformance/src/app.ts'

const LIMIT = '64mb'

/**
 * The Nest app with the module and the conformance handler.
 *
 * @param profile - The options of the module.
 */
export async function nestApp(profile: Profile): Promise<INestApplication> {
  const handler = conformanceHandler()

  class ConformanceController {
    async handle(req: Request & { rawBody?: Buffer }, res: Response) {
      await sendResponse(res, await handler(fetchRequest(req, req.rawBody)))
    }
  }
  Controller()(ConformanceController)
  const descriptor = Object.getOwnPropertyDescriptor(ConformanceController.prototype, 'handle')
  All('{*path}')(ConformanceController.prototype, 'handle', descriptor as PropertyDescriptor)
  Req()(ConformanceController.prototype, 'handle', 0)
  Res()(ConformanceController.prototype, 'handle', 1)

  class ConformanceModule {}
  Module({
    imports: [
      IdempotencyModule.forRoot<Request>({
        ...PROFILE_OPTIONS[profile],
        store: new MemoryStore(),
        scope: req => req.get('x-user'),
        onEvent: () => undefined,
      }),
    ],
    controllers: [ConformanceController],
  })(ConformanceModule)

  // An exception of the handler gets the 500 of the exception filter. The app has no logger.
  const app = await NestFactory.create<NestExpressApplication>(ConformanceModule, {
    logger: false,
    rawBody: true,
    bodyParser: false,
  })
  app.useBodyParser('json', { limit: LIMIT })
  app.useBodyParser('urlencoded', { limit: LIMIT, extended: true })
  return app
}

/**
 * Serves the app.
 *
 * @param port - The port. 0 picks a free port.
 * @param profile - The options of the module.
 */
export async function serve(port: number, profile: Profile): Promise<Served> {
  const app = await nestApp(profile)
  await app.listen(port, '127.0.0.1')
  const actual = Number(new URL(await app.getUrl()).port)
  return { port: actual, url: `http://127.0.0.1:${actual}`, close: () => app.close() }
}

if (import.meta.main) {
  const served = await serve(
    Number(process.argv[2] ?? 4306),
    profileFrom(process.env.FW_IDEM_PROFILE),
  )
  console.log(`The NestJS conformance app listens on ${served.url}`)
}
