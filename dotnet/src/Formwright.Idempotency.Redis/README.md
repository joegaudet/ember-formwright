# Formwright.Idempotency.Redis

A Redis store for `Formwright.Idempotency`, on
StackExchange.Redis. Use it when more than one process of your app serves requests.

The package targets .NET 11 (`net11.0`) and .NET 10 (`net10.0`). CI runs the tests and the
conformance suite on each of the two.

## Install

```sh
dotnet add package Formwright.Idempotency
dotnet add package Formwright.Idempotency.Redis
```

## Set up the store

This is the code of the conformance app (`dotnet/conformance/`), with the store `redis`. The
conformance app takes the user from the `X-User` header. In your app, remove the `Scope` line.

```csharp
using Formwright.Idempotency;
using Formwright.Idempotency.Redis;
using StackExchange.Redis;

var builder = WebApplication.CreateBuilder(args);

var redis = await ConnectionMultiplexer.ConnectAsync(RedisUrls.ToConfigurationOptions(Environment.GetEnvironmentVariable("FW_IDEM_REDIS_URL")!));
builder.Services.AddSingleton<IConnectionMultiplexer>(redis);
builder.Services.AddSingleton<IIdempotencyStore, RedisStore>();
builder.Services.AddIdempotency(options =>
{
    options.Scope = context => context.Request.Headers["X-User"].FirstOrDefault();
    options.Required = new[] { "/required" };
});

var app = builder.Build();
app.UseIdempotency();
```

`RedisUrls.ToConfigurationOptions` reads a URL such as `redis://user:password@host:6379/0`. It
also reads `rediss://` for TLS. You can also give `ConnectionMultiplexer` its usual
configuration string.

## Options

Give a `RedisStoreOptions` to the constructor, or add one to the services.

| Option     | Default          | Description                                                |
| ---------- | ---------------- | ---------------------------------------------------------- |
| `Prefix`   | `"idempotency:"` | The start of each Redis key.                               |
| `Database` | `-1`             | The Redis database. `-1` is the default of the connection. |

```csharp
builder.Services.AddSingleton<IIdempotencyStore>(provider => new RedisStore(
    provider.GetRequiredService<IConnectionMultiplexer>(),
    new RedisStoreOptions { Prefix = "orders-api:idempotency:" }));
```

## The data

Each record is one Redis string. Its key is `<Prefix><store key>`, and the store key is a
SHA-256 in hex. A Redis dump shows no client key. The value is JSON of this shape:

```json
{
  "v": 1,
  "state": "completed",
  "fingerprint": "<64 hex characters>",
  "token": "<random>",
  "response": { "status": 201, "headers": [["location", "/orders/41"]], "body": "<base64>" }
}
```

An in-flight record has no `response`. Redis deletes a record at its expiry: the lock timeout
for an in-flight record, and the `Ttl` for a completed record.

- A claim is `SET key value NX PX <lock timeout>`. When the key is there, the store reads it
  with `GET`.
- A save and a release are Lua scripts. Each script checks that the record is still in flight
  and that it has the token of the claim. So a slow request whose lock expired cannot write over
  a newer claim.

The Redis server must have the `cjson` library in Lua. Redis and Valkey have it.
