# @ember-formwright/idempotency

The server part of idempotent submits. A POST or a PATCH with an `Idempotency-Key` header runs
one time. A retry with the same key and the same body gets the first response again, with the
header `Idempotent-Replayed: true`. The package follows the IETF draft
[draft-ietf-httpapi-idempotency-key-header-09](https://datatracker.ietf.org/doc/html/draft-ietf-httpapi-idempotency-key-header-09).

```bash
npm install @ember-formwright/idempotency
```

Add the middleware to a Hono app:

```ts
import { Hono } from 'hono'
import { MemoryStore, idempotency } from '@ember-formwright/idempotency'

const app = new Hono()
app.use('*', idempotency({ store: new MemoryStore(), required: ['/payments'] }))
```

Or wrap a Fetch API handler (Bun, Deno, Cloudflare Workers):

```ts
import { MemoryStore, withIdempotency } from '@ember-formwright/idempotency'

const store = new MemoryStore()

export default {
  fetch: withIdempotency(app.fetch, { store, required: ['/payments'] }),
}
```

Each other framework has its own package:

| Framework | Package                                 | Mount                                        |
| --------- | --------------------------------------- | -------------------------------------------- |
| Express   | `@ember-formwright/idempotency-express` | `app.use(idempotency({ store }))`            |
| Koa       | `@ember-formwright/idempotency-koa`     | `app.use(idempotency({ store }))`            |
| Fastify   | `@ember-formwright/idempotency-fastify` | `await app.register(idempotency, { store })` |
| NestJS    | `@ember-formwright/idempotency-nest`    | `IdempotencyModule.forRoot({ store })`       |
| Next.js   | `@ember-formwright/idempotency-next`    | `createIdempotency({ store })`               |

| Request                                     | Answer                                                    |
| ------------------------------------------- | --------------------------------------------------------- |
| A new key                                   | The handler runs. The middleware saves its response.      |
| The same key and body, after the first one  | The saved response, with `Idempotent-Replayed: true`.     |
| The same key and body, during the first one | 409 `in-progress`, with `Retry-After: 1`.                 |
| The same key and another body               | 422 `key-reused`.                                         |
| No key, on a route in `required`            | 400 `missing-key`.                                        |
| A key out of the format                     | 400 `invalid-key`.                                        |
| A 5xx, 408, 425 or 429 of the handler       | The middleware deletes the record, so a retry runs again. |

Each error is an RFC 9457 problem (`application/problem+json`). A key is 16 to 255 characters
from `A-Z`, `a-z`, `0-9`, `.`, `_`, `:` and `-`. The middleware joins the key with the user, the
method and the path, so two users with one key get two records.

## Options

| Option             | Default                                        | Meaning                                            |
| ------------------ | ---------------------------------------------- | -------------------------------------------------- |
| `store`            | (none)                                         | The place that keeps the records.                  |
| `scope(request)`   | a hash of `Authorization`, else anonymous      | The principal of a request, for example a user id. |
| `methods`          | `['POST', 'PATCH']`                            | The methods to protect.                            |
| `required`         | `false`                                        | `true`, a list of paths, or a function.            |
| `ttl`              | 24 hours                                       | How long a saved response stays, in ms.            |
| `lockTimeout`      | 60 seconds                                     | How long a request in flight holds its key, in ms. |
| `saveServerErrors` | `false`                                        | Save a 5xx response too.                           |
| `maxBodyBytes`     | 10 MiB                                         | A bigger request passes with no protection.        |
| `maxResponseBytes` | 1 MiB                                          | A bigger response is replayed with an empty body.  |
| `saveHeaders`      | `[]`                                           | More response headers to save. Never `Set-Cookie`. |
| `onEvent(event)`   | warnings for `too-large` and `anonymous-scope` | Gets each event, for logs and metrics.             |

## A middleware of your own

`IdempotencyEngine` has no framework. Call `begin` before the handler. It returns `pass`,
`respond` (a replay or a problem) or `proceed`. After the handler, call `finish` with the
response, or `abort` on an exception. The vectors in `protocol/vectors` of the repository give
each rule of the protocol.

A framework on the `http` module of Node.js can use the parts of the Express, Koa, Fastify and
NestJS packages:

- `readNodeBody(req, limit)` reads the raw body, then puts the bytes back on the stream.
- `captureNodeResponse(res, options)` saves what the handler writes. The response ends after
  the save.
- `writeNodeResponse(res, saved)` writes a saved response.
- `logEvents(logger)` sends each event to the logger of the framework.

The plan: [Idempotent submits](https://joegaudet.com/ember-formwright/docs/prd/2026-12-04-idempotent-submits/).
