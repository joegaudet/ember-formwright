# Formwright.Idempotency

ASP.NET Core middleware for the `Idempotency-Key` header
([draft-ietf-httpapi-idempotency-key-header](https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/)).
A client sends a key with a POST. The middleware runs the handler one time for each key and
saves the response. A retry with the same key gets the saved response, and the handler does not
run again.

The package follows the Idempotency Protocol of Formwright. The TypeScript, Ruby, Python, PHP,
Java, Go and C# middlewares give the same answers to the same requests.

The package targets .NET 11 (`net11.0`) and .NET 10 (`net10.0`). CI runs the tests and the
conformance suite on each of the two.

## Install

```sh
dotnet add package Formwright.Idempotency
```

For a store that more than one process can use, also add one of these packages:

- `Formwright.Idempotency.Redis`: a Redis store on StackExchange.Redis.
- `Formwright.Idempotency.EntityFrameworkCore`: an EF Core store in a SQL database.

## Set up the middleware

This is the code of the conformance app (`dotnet/conformance/`). The conformance app takes the
user from the `X-User` header. In your app, remove the `Scope` line: then the scope is the user
of `HttpContext.User`.

```csharp
using Formwright.Idempotency;

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton<IIdempotencyStore>(new MemoryStore());
builder.Services.AddIdempotency(options =>
{
    options.Scope = context => context.Request.Headers["X-User"].FirstOrDefault();
    options.Required = new[] { "/required" };
});

var app = builder.Build();

app.UseIdempotency();
app.MapPost("/orders", (Order order) => Results.Created($"/orders/{order.Id}", order));

app.Run();
```

Put `UseIdempotency` after `UseAuthentication` and after `UseRouting`. A `WebApplication` adds
`UseRouting` for you. The middleware then sees the user and the endpoint of the request.

`AddIdempotency` uses the `Store` option. When `Store` is null, it uses the `IIdempotencyStore`
of the services. When there is no store, `UseIdempotency` throws an exception.

## Require a key on an endpoint

A protected request with no key runs the handler with no protection. To refuse such a request
with `400 missing-key`, use one of these:

```csharp
app.MapPost("/payments", CreatePayment).RequireIdempotency();
app.MapPost("/refunds", [Idempotent] (Refund refund) => Results.Created("/refunds/1", refund));

[Idempotent]
public class TransfersController : ControllerBase { }
```

The `Required` option does the same for paths: `true` for each route, or a list of paths.
`KeyRequirement.When((path, method) => ...)` takes a function.

The `Methods` option still decides which methods the middleware protects. To protect a `PUT`
endpoint, add `PUT` to `Methods`.

## What the client sends

```http
POST /orders HTTP/1.1
Content-Type: application/json
Idempotency-Key: "8e03978e-40d5-43e8-bc93-6894a57f9324"

{"sku":"TBL-OAK-180","qty":1}
```

The key is a Structured Field string of 16 to 255 characters: letters, digits, `-` and `_`.
Make one new key for each operation, for example a UUID, and send the same key in each retry.

## The answers

| Request                                            | Answer                                                   |
| -------------------------------------------------- | -------------------------------------------------------- |
| A new key                                          | The handler runs. The middleware saves its response.     |
| The same key and the same request, after the first | The saved response, with `Idempotent-Replayed: true`.    |
| The same key while the first request still runs    | `409` `in-progress`, with `Retry-After: 1`.              |
| The same key with another body, query or method    | `422` `key-reused`.                                      |
| A key that is not in the format                    | `400` `invalid-key`.                                     |
| No key on a required route                         | `400` `missing-key`.                                     |
| A body over `MaxBodyBytes`                         | The handler runs with no protection (event `too-large`). |

Each problem is an RFC 9457 `application/problem+json` body with `Content-Language: en`. Its
`type` is `https://joegaudet.com/ember-formwright/guide/going-further/idempotency.md#<name>`.

A `5xx`, a `408`, a `425` and a `429` release the key, so that a retry runs the handler again.
An exception in the handler also releases the key, and then goes on to the framework. Each
other status is saved, also a `4xx`.

A replay keeps the status, the body and these headers: `Content-Type`, `Content-Language`,
`Location`, `ETag`, `Last-Modified`, `Cache-Control`, `Link`, and the headers of `SaveHeaders`.
A replay never has `Set-Cookie`.

## Options

| Option             | Default             | Description                                                                                 |
| ------------------ | ------------------- | ------------------------------------------------------------------------------------------- |
| `Store`            | null                | The store. When null, the middleware uses the `IIdempotencyStore` of the services.          |
| `Methods`          | `["POST", "PATCH"]` | The methods to protect.                                                                     |
| `Required`         | `false`             | Refuse a request with no key: `true`, a list of paths, or `KeyRequirement.When(...)`.       |
| `Ttl`              | 24 hours            | How long a completed record stays.                                                          |
| `LockTimeout`      | 60 seconds          | How long an in-flight record stays. After it, a retry runs the handler again.               |
| `SaveServerErrors` | `false`             | Save a `5xx` response too.                                                                  |
| `MaxBodyBytes`     | 10 MiB              | A bigger request body passes with no protection.                                            |
| `MaxResponseBytes` | 1 MiB               | A bigger response is saved with an empty body. The replay keeps the status and the headers. |
| `SaveHeaders`      | `[]`                | More response headers to keep.                                                              |
| `OnEvent`          | Writes to the log   | Gets each `IdempotencyEvent`.                                                               |
| `Scope`            | The user            | Gives the principal of a request. See "The scope".                                          |

## The scope

A key belongs to one scope, one method and one path. Two users can send the same key, and
each user gets a different record. The scope of a request is the first of these:

1. `user:<id>`: the value of `Scope`. With no `Scope` function, the value of the
   `ClaimTypes.NameIdentifier` claim of `HttpContext.User`.
2. `authorization:<SHA-256 of the Authorization header>`.
3. `anonymous`.

All anonymous clients share the keys of the `anonymous` scope. The middleware writes the
`anonymous-scope` warning one time when a required route has this scope.

## Events and logs

The middleware gives each event to `OnEvent`: `claimed`, `saved`, `released`, `replayed`,
`in-progress`, `key-reused`, `missing-key`, `invalid-key`, `too-large` and `anonymous-scope`.
Each event has the method, the path, the store key and the time since the start of the request.

The default `OnEvent` writes one `Debug` line for each event to the logger
`Formwright.Idempotency.IdempotencyEngine`. It writes a `Warning` for `too-large` and
`anonymous-scope`.

```json
{ "Logging": { "LogLevel": { "Formwright.Idempotency": "Debug" } } }
```

## Stores

| Store                            | Package                                      | Use                                     |
| -------------------------------- | -------------------------------------------- | --------------------------------------- |
| `MemoryStore`                    | `Formwright.Idempotency`                     | One process: development and tests.     |
| `RedisStore`                     | `Formwright.Idempotency.Redis`               | More than one process, with Redis.      |
| `EntityFrameworkStore<TContext>` | `Formwright.Idempotency.EntityFrameworkCore` | More than one process, with a database. |

To write a store, implement `IIdempotencyStore`: `ClaimAsync`, `CompleteAsync` and
`ReleaseAsync`. A claim must be atomic: when 50 requests claim one key at the same time,
exactly one gets `Claimed`. A record is live until its expiry time, inclusive.

## Memory

The middleware reads the body of a protected request into memory, up to `MaxBodyBytes`. The
handler then reads the same bytes. The middleware also keeps the full response in memory until
it saves the record. Requests with no key and methods out of `Methods` do not use these buffers.
