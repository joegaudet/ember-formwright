# Idempotent submits

A save is a POST or a PATCH. When the network loses the response, the user does not know if the
server saved the data. The user submits again, and the server can save the data two times: two
orders, or two payments.

Formwright gives each save an `Idempotency-Key`. A retry of the same data sends the same key. A
middleware on the server saves the first response under the key. For a retry, it sends the saved
response again, and the handler does not run.

<Example @name="idempotent-submit" @title="A retry after a lost response" />

## The key of a form

- The form makes a key when a save reads `idempotencyKey`. A save that does not read it makes
  no key.
- The form keeps the key while saves fail and no field changes. So a retry of the same data sends
  the same key.
- The form drops the key after a successful submit, a reset, a change of a field, or a
  [key-reused](#key-reused) problem. The next save gets a new key.
- Each form of a tree has its own key, because each save is its own request. A failure keeps the
  key of each form in the tree.
- A change in a nested form also drops the key of each parent form, because the save of a parent
  can send the data of the nested form.
- `f.state.idempotencyKey` is the key that the next save sends again. It is `undefined` before the
  first save and after a success.

The key is a version 4 UUID from `crypto.randomUUID`. A browser has it only in a secure context:
HTTPS, or `localhost`.

<div class="callout">

The form sees only the changes of its fields. When your code changes the model outside a field,
the key stays. The server then refuses the retry with [key-reused](#key-reused), and the next
submit works.

</div>

## Send the key

`@onSubmit` and the `save` of an adapter get a second argument, `{ idempotencyKey }`.
`idempotencyHeaders(key)` gives the header for `fetch`:

```ts
import { IdempotencyError, idempotencyHeaders, type SaveContext } from '@ember-formwright/ember'

save = async (order: Order, { idempotencyKey }: SaveContext) => {
  const response = await fetch('/api/orders', {
    method: 'POST',
    headers: { ...idempotencyHeaders(idempotencyKey), 'Content-Type': 'application/json' },
    body: JSON.stringify(order),
  })
  if (!response.ok) {
    throw (await IdempotencyError.from(response)) ?? new Error(response.statusText)
  }
}
```

```hbs
<Form @model={{this.order}} @onSubmit={{this.save}} as |f|>
  <f.Errors />
  <f.Field @for='qty' @control='number' @label='Quantity' />
  <f.Submit />
</Form>
```

A save with one parameter works as before. A server with no middleware ignores the header.

With WarpDrive or ember-data, `warpDriveAdapter` gives the key to `record.save()`. See
[Idempotent saves](./data-layers.md#idempotent-saves) for the adapter and the request handler.

A cross-origin API must allow the request header `Idempotency-Key`. It must also expose the
response header `Idempotent-Replayed` in its CORS setup.

## Problems from the server

The middleware refuses a bad request with an RFC 9457 problem, as `application/problem+json`.
The `type` of each problem is a link to a section below. `IdempotencyError.from(response)` reads
the problem. It returns an `IdempotencyError` with `type`, `status` and `retryAfter`. For any
other response, it returns `null`. Throw the error from the save, so the form can read it.

### missing-key

**400 Bad Request.** The route requires a key, and the request has none. Send the key of the form
with `idempotencyHeaders`.

### invalid-key

**400 Bad Request.** The key is not a Structured Field string of 16 to 255 characters. The
characters are letters, digits, `.`, `_`, `:` and `-`. Send the key of the form with
`idempotencyHeaders`. Do not make your own key.

### in-progress

**409 Conflict**, with `Retry-After: 1`. The first request with this key is still running. Wait
for the seconds of `error.retryAfter`, then submit again. The retry gets the saved response.

### key-reused

**422 Unprocessable Content.** The key went with different data before. The form drops the key.
`<f.Errors>` then shows "This form changed since the last try. Submit again." The next submit
sends a new key, and `@failedSubmit` gets the error.

The message is `formwright.form.keyReused` in the [catalog](../internationalization/catalogs.md).

<div class="callout">

A body that changes on each try causes this problem on each retry. An example is a time stamp
that the serializer adds. Remove the value that changes from the body.

</div>

## The server

Put a middleware in front of each route that saves data. Each middleware follows the
[Idempotency Protocol](https://joegaudet.com/ember-formwright/docs/prd/2026-12-04-idempotency-protocol/index.html)
and passes the same conformance suite.

| Server                       | Package                                                                                                                        | Setup                                                                 |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| Hono                         | `@ember-formwright/idempotency`                                                                                                | `app.use('*', idempotency({ store }))`                                |
| Next.js route handlers       | `@ember-formwright/idempotency-next`                                                                                           | `export const POST = idempotent(handler)`                             |
| Express                      | `@ember-formwright/idempotency-express`                                                                                        | `app.use(idempotency({ store }))`, before the body parsers            |
| Koa                          | `@ember-formwright/idempotency-koa`                                                                                            | `app.use(idempotency({ store }))`, before the body parser             |
| Fastify                      | `@ember-formwright/idempotency-fastify`                                                                                        | `await app.register(idempotency, { store })`                          |
| NestJS                       | `@ember-formwright/idempotency-nest`                                                                                           | `IdempotencyModule.forRoot({ store })` in `imports`                   |
| The Fetch API (Bun or Deno)  | `@ember-formwright/idempotency`                                                                                                | `export default { fetch: withIdempotency(app.fetch, { store }) }`     |
| Rails                        | gem [`formwright-idempotency`](https://github.com/joegaudet/ember-formwright/tree/main/ruby/formwright-idempotency)            | `config.idempotency.store = Formwright::Idempotency::MemoryStore.new` |
| Rack (Sinatra, Hanami, Roda) | gem [`formwright-idempotency`](https://github.com/joegaudet/ember-formwright/tree/main/ruby/formwright-idempotency)            | `use Formwright::Idempotency::Middleware, store: store`               |
| Django                       | [`formwright-idempotency[django]`](https://github.com/joegaudet/ember-formwright/tree/main/python/formwright-idempotency)      | `formwright_idempotency.django.IdempotencyMiddleware` in `MIDDLEWARE` |
| FastAPI and Starlette        | [`formwright-idempotency`](https://github.com/joegaudet/ember-formwright/tree/main/python/formwright-idempotency)              | `app.add_middleware(IdempotencyMiddleware, store=store)`              |
| Flask                        | [`formwright-idempotency`](https://github.com/joegaudet/ember-formwright/tree/main/python/formwright-idempotency)              | `Idempotency(app, store=store)`                                       |
| Laravel                      | [`formwright/idempotency-laravel`](https://github.com/joegaudet/ember-formwright/tree/main/php/formwright-idempotency-laravel) | `Route::post(...)->middleware('idempotent')`                          |
| Symfony                      | [`formwright/idempotency-symfony`](https://github.com/joegaudet/ember-formwright/tree/main/php/formwright-idempotency-symfony) | `FormwrightIdempotencyBundle` in `config/bundles.php`                 |
| Spring Boot                  | [`formwright-idempotency-spring-boot-starter`](https://github.com/joegaudet/ember-formwright/tree/main/java)                   | `formwright.idempotency.store` in `application.yml`                   |
| ASP.NET Core                 | [`Formwright.Idempotency`](https://github.com/joegaudet/ember-formwright/tree/main/dotnet)                                     | `builder.Services.AddIdempotency(…)`, then `app.UseIdempotency()`     |
| net/http                     | [`go/idempotency`](https://github.com/joegaudet/ember-formwright/tree/main/go/idempotency)                                     | `idempotency.Middleware(options)(handler)`                            |
| Gin                          | [`go/idempotency/gin`](https://github.com/joegaudet/ember-formwright/tree/main/go/idempotency)                                 | `r.Use(ginidem.New(options))`                                         |
| Echo                         | [`go/idempotency/echo`](https://github.com/joegaudet/ember-formwright/tree/main/go/idempotency)                                | `e.Use(echoidem.New(options))`                                        |

```ts
import { Hono } from 'hono'
import { MemoryStore, idempotency } from '@ember-formwright/idempotency'

const app = new Hono()
app.use('*', idempotency({ store: new MemoryStore(), scope: c => c.get('user')?.id }))
```

- **Scope.** A key belongs to one user. Give the `scope` option the id of the user. With no
  scope, the middleware uses a hash of the `Authorization` header. With no header, all clients
  share one scope, and the middleware writes a warning.
- **Store.** `MemoryStore` keeps the records in one process. Use it for one server and for
  tests. With more than one process, use a Redis store or a SQL store. In Node, use `RedisStore`
  with ioredis or node-redis, or `SqlStore` with pg or mysql2. The README of each package gives
  its stores.
- **Methods.** The middleware protects POST and PATCH. Add methods with the `methods` option.
- **Large bodies.** The middleware keeps the body in memory to make its hash. A body over
  `maxBodyBytes` (10 MiB) passes with no protection, and the middleware reports a `too-large`
  event. A form with a 10 MiB file sends a body a little larger than 10 MiB. If a form uploads
  large files, set `maxBodyBytes` higher. The README of each package gives the name of the
  option in its language.
- **Errors.** A 5xx response or an exception does not save a record, so a retry runs the
  handler again.
