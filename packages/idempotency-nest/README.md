# @ember-formwright/idempotency-nest

Runs each POST and PATCH of a NestJS app one time. A retry with the same `Idempotency-Key` and
the same body gets the first response again, with `Idempotent-Replayed: true`. The rules and the
options are in [@ember-formwright/idempotency](../idempotency/README.md).

```bash
npm install @ember-formwright/idempotency-nest
```

Import the module, and create the app with `rawBody: true`:

```ts
import { Module } from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import { IdempotencyModule, MemoryStore } from '@ember-formwright/idempotency-nest'

@Module({
  imports: [IdempotencyModule.forRoot({ store: new MemoryStore() })],
  controllers: [OrdersController],
})
class AppModule {}

const app = await NestFactory.create(AppModule, { rawBody: true })
```

`forRoot` adds `IdempotencyInterceptor` to each route. Put `@Idempotent()` on a route, or on a
controller, to require a key there. A request with no key then gets 400.

```ts
@Controller('payments')
export class PaymentsController {
  @Post()
  @Idempotent()
  create(@Body() payment: PaymentDto) {
    return this.payments.create(payment)
  }
}
```

The interceptor uses the raw body for the fingerprint. Nest keeps it for JSON and form bodies
with `rawBody: true`. The interceptor reads each other body, for example a multipart body, from
the request stream, and puts the bytes back for `FileInterceptor`.

- The scope is the `id` of `req.user`, as the guard of Passport sets it. Without a user, it is a
  hash of the `Authorization` header. Give `scope(req)` for another principal.
- The interceptor saves the response as Nest writes it, also a `StreamableFile` and a route with
  `@Res()`.
- An exception of the handler deletes the record, then goes on to the exception filters.
- With no `onEvent`, the interceptor writes each event to the Nest `Logger`, with the context
  `Idempotency`: one debug line for each event, and a warning for `too-large` and
  `anonymous-scope`.
- The package targets the Express platform. On the Fastify platform, Fastify parses a text body
  before the interceptor, and Nest does not keep its raw bytes. Then the request gets a 500 that
  says why.

Use a Redis store or a SQL store in production. A second instance of the app does not share a
memory store.

## Versions

The module works on NestJS 11.2 and later, and on NestJS 12. CI runs the tests and the
conformance app on the two lanes of `protocol/support.json`. The tests use the Express platform
and the Fastify platform of the same NestJS major.

| Lane     | Node.js | NestJS |
| -------- | ------- | ------ |
| newest   | 26      | 12     |
| previous | 24      | 11     |
