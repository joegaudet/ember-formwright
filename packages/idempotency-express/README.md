# @ember-formwright/idempotency-express

Runs each POST and PATCH of an Express app one time. A retry with the same `Idempotency-Key`
and the same body gets the first response again, with `Idempotent-Replayed: true`. The rules
and the options are in [@ember-formwright/idempotency](../idempotency/README.md).

```bash
npm install @ember-formwright/idempotency-express
```

Mount the middleware after the authentication middleware, and before the body parsers and the
routes:

```ts
import express from 'express'
import { MemoryStore, idempotency } from '@ember-formwright/idempotency-express'

const app = express()
app.use(passport.session())
app.use(idempotency({ store: new MemoryStore(), required: ['/payments'] }))
app.use(express.json())

app.post('/orders', async (req, res) => {
  res.status(201).json(await createOrder(req.body))
})
```

The middleware reads the raw body for the fingerprint, then puts the bytes back on the request.
`express.json()`, multer and the handler then read the full body. If a body parser must come
first, keep the raw bytes in `req.rawBody` with its `verify` option.

- The scope is the `id` of `req.user`, as Passport sets it. Without a user, it is a hash of the
  `Authorization` header. Give `scope(req)` for another principal.
- Mount the middleware after `compression()`. Then it saves the body before the compression.
- An error that goes to `next(error)` goes on to the error handler of Express. A 5xx from the
  error handler deletes the record, so a retry runs the handler again.
- Express 4 does not catch the rejection of an async handler. Catch the error and give it to
  `next(error)`. If you do not, the request does not end, and the key stays in progress until
  `lockTimeout`.
- Express has no logger. With no `onEvent`, the middleware writes the warnings with
  `console.warn`.

Use a Redis store or a SQL store in production. A second instance of the app does not share a
memory store.

## Versions

The middleware works on Express 4.22 and later, and on Express 5. CI runs the tests and the
conformance app on the two lanes of `protocol/support.json`:

| Lane     | Node.js | Express |
| -------- | ------- | ------- |
| newest   | 26      | 5       |
| previous | 24      | 4       |
