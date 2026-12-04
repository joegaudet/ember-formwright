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

## Stores

A store keeps the records. The package has three stores. The Redis store and the SQL store take
a client that you make, so the package has no runtime dependency. They run where the client
runs.

| Store         | Use it for                                      | Client                                 |
| ------------- | ----------------------------------------------- | -------------------------------------- |
| `MemoryStore` | Tests, and an app with one process.             | None                                   |
| `RedisStore`  | An app with more than one process.              | node-redis (`redis`), or `ioredis`     |
| `SqlStore`    | An app with more than one process and no Redis. | `pg` (PostgreSQL), or `mysql2` (MySQL) |

### Redis

Give the store a connected client:

```ts
import { createClient } from 'redis'
import { RedisStore, idempotency } from '@ember-formwright/idempotency'

const redis = await createClient({ url: process.env.REDIS_URL }).connect()
app.use(idempotency({ store: new RedisStore(redis) }))
```

The code is the same for ioredis:

```ts
import { Redis } from 'ioredis'
import { RedisStore } from '@ember-formwright/idempotency'

const store = new RedisStore(new Redis(process.env.REDIS_URL))
```

`RedisStore` finds the kind of client: an ioredis client has `call`, and a node-redis client
has `sendCommand`. So you change only the line that makes the client.

A claim is one `SET` with `NX` and `PX`. `complete` and `release` run a Lua script that compares
the token. Redis deletes each record when it expires. Each record is one key,
`idempotency:<store key>`, with a JSON value. The Go, Ruby and C# stores use the same key and the
same value, so apps in those languages can share one Redis. The option `prefix` changes the
start of each key.

### SQL

Give the store a pool, and make the table:

```ts
import pg from 'pg'
import { SqlStore, idempotency } from '@ember-formwright/idempotency'

const store = new SqlStore(new pg.Pool({ connectionString: process.env.DATABASE_URL }))
await store.createTable()
app.use(idempotency({ store }))
```

The code is the same for MySQL:

```ts
import mysql from 'mysql2/promise'
import { SqlStore } from '@ember-formwright/idempotency'

const store = new SqlStore(mysql.createPool(process.env.DATABASE_URL))
```

`SqlStore` finds the dialect: a `mysql2` client has `execute`, and a `pg` client has only
`query`. Each record is one row of the table `idempotency_records`, and the store key is its
primary key. Each statement uses bound parameters only.

Make the table in one of two ways:

- Put the SQL of `sqlSchema('postgres')` or `sqlSchema('mysql')` in a migration.
- Call `store.createTable()` at start. It runs the same SQL, with `IF NOT EXISTS`.

The PostgreSQL table is the table of the Go, Ruby and C# stores. A claim on PostgreSQL is one
`INSERT … ON CONFLICT DO UPDATE … WHERE expires_at < now`. On MySQL, it is an `INSERT IGNORE`,
then one `UPDATE` that takes over an expired row. A claim takes over an expired row of its own
key, so the table works with no clean-up. To keep the table small, call `store.deleteExpired()`
from a job, for example one time each hour.

The store compares times from the clock of the app. Keep the clocks of the app servers correct.
By default, each commit of PostgreSQL and MySQL waits for the disk. A request with a key has two
commits: the claim and the saved response. On a slow disk, these commits are most of the time
that the store adds. By default, MySQL 8.0 also writes its binary log to the disk on each commit,
so a MySQL commit costs more.

| Option   | Store        | Default               | Meaning                                       |
| -------- | ------------ | --------------------- | --------------------------------------------- |
| `prefix` | `RedisStore` | `idempotency:`        | The start of each Redis key.                  |
| `table`  | `SqlStore`   | `idempotency_records` | The table. A name with a schema is valid too. |
| `now`    | `SqlStore`   | `Date.now`            | The clock, in milliseconds. Tests set it.     |

### A store of your own

Implement `IdempotencyStore`: `claim`, `complete` and `release`. The claim must be atomic.
`complete` and `release` must change the record only when its token is the token of the caller.
In the repository, `packages/idempotency/tests/store-suite.ts` has the cases that each store
passes. Run them against your store.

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

## Versions

CI runs the tests and the conformance apps on the two lanes of `protocol/support.json`: Hono 4
on Node.js 26, and Hono 3 on Node.js 24. The Redis store and the SQL store run in both lanes.

The plan: [Idempotent submits](https://joegaudet.com/ember-formwright/docs/prd/2026-12-04-idempotent-submits/).
