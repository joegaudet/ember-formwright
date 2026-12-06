# @ember-formwright/idempotency-koa

Runs each POST and PATCH of a Koa app one time. A retry with the same `Idempotency-Key` and the
same body gets the first response again, with `Idempotent-Replayed: true`. The rules and the
options are in [@ember-formwright/idempotency](../idempotency/README.md).

```bash
npm install @ember-formwright/idempotency-koa
```

Mount the middleware after the authentication middleware, and before the body parser and the
routes:

```ts
import Koa from 'koa'
import { bodyParser } from '@koa/bodyparser'
import { MemoryStore, idempotency } from '@ember-formwright/idempotency-koa'

const app = new Koa()
app.use(passport.session())
app.use(idempotency({ store: new MemoryStore(), required: ['/payments'] }))
app.use(bodyParser())
app.use(router.routes())
```

The middleware reads the raw body for the fingerprint, then puts the bytes back on `ctx.req`.
The body parser, a multipart parser and the handler then read the full body.

- The scope is the `id` of `ctx.state.user`, as koa-passport sets it. Without a user, it is a
  hash of the `Authorization` header. Give `scope(ctx)` for another principal. Give the type of
  your context to read it: `idempotency<Context>({ … })`.
- The middleware saves `ctx.body` as Koa sends it: a buffer, a string, JSON or a stream. Mount
  it after `koa-compress`, so that it saves the body before the compression.
- An exception of the handler deletes the record, then goes on to Koa.
- A handler that sets `ctx.respond = false` writes the response itself. The middleware does
  not save it, and deletes the record.
- Koa has no logger. With no `onEvent`, the middleware writes the warnings with
  `console.warn`.

Use a Redis store or a SQL store in production. A second instance of the app does not share a
memory store.

## Versions

The middleware works on Koa 2.16 and later, and on Koa 3. CI runs the tests and the conformance
app on the two lanes of `protocol/support.json`:

| Lane     | Node.js | Koa |
| -------- | ------- | --- |
| newest   | 26      | 3   |
| previous | 24      | 2   |
