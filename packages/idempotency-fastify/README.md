# @ember-formwright/idempotency-fastify

Runs each POST and PATCH of a Fastify app one time. A retry with the same `Idempotency-Key` and
the same body gets the first response again, with `Idempotent-Replayed: true`. The rules and the
options are in [@ember-formwright/idempotency](../idempotency/README.md).

```bash
npm install @ember-formwright/idempotency-fastify
```

Register the plugin with `await`, before the routes and before `@fastify/compress`:

```ts
import Fastify from 'fastify'
import { MemoryStore, idempotency } from '@ember-formwright/idempotency-fastify'

const app = Fastify({ logger: true })
await app.register(idempotency, { store: new MemoryStore(), required: ['/payments'] })

app.post('/orders', async (request, reply) => {
  reply.code(201)
  return createOrder(request.body)
})
```

The plugin adds its hooks to each route that comes after it, also in a child plugin. A route
that comes before it has no protection.

| Hook         | Work                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------- |
| `preParsing` | The last hook of the route. It reads the raw body, then gives it to the body parser.                                 |
| `preHandler` | The last hook of the route, after the hooks that set `request.user`. It claims the key, or sends the saved response. |
| `onSend`     | It saves the payload before Fastify sends it: a string, a buffer, a stream or a `Response`.                          |
| `onError`    | An exception of the handler deletes the record.                                                                      |

The body parsers of Fastify and `@fastify/multipart` need no change.

- The scope is the `id` of `request.user`, as `@fastify/jwt` and `@fastify/passport` set it.
  Without a user, it is a hash of the `Authorization` header. Give `scope(request)` for another
  principal.
- With no `onEvent`, the plugin writes each event to `app.log`: one debug line for each event,
  and a warning for `too-large` and `anonymous-scope`.
- A reply that `reply.hijack()` takes is not saved. The plugin deletes the record.

Use a Redis store or a SQL store in production. A second instance of the app does not share a
memory store.

## Versions

The plugin works on Fastify 4.29 and later, and on Fastify 5. CI runs the tests and the
conformance app on the two lanes of `protocol/support.json`:

| Lane     | Node.js | Fastify | `@fastify/multipart` in the tests |
| -------- | ------- | ------- | --------------------------------- |
| newest   | 26      | 5       | 10                                |
| previous | 24      | 4       | 8                                 |
