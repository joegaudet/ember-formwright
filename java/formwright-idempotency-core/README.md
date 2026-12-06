# formwright-idempotency-core

The engine of the Formwright idempotency middleware for Java, with no dependency. It implements
version 1 of the Idempotency Protocol of Formwright: the key parse, the scope, the fingerprint, the
claim, the save and release rules, the saved headers, the problems and the events. It passes the
five vector files in `protocol/vectors`.

For a Spring Boot app, use
[formwright-idempotency-spring-boot-starter](../formwright-idempotency-spring-boot-starter/README.md).
It adds the filters, the configuration and the Redis and JDBC stores. Use this module alone to put
the engine in another framework.

The engine needs Java 21 or later. CI tests it on Java 25 and on Java 21.

## Install

```kotlin
dependencies {
    implementation("com.joegaudet.formwright:formwright-idempotency-core:0.1.0")
}
```

## Use the engine

An adapter of a framework does three steps:

1. Give the request to `IdempotencyEngine.begin`. The result is `Pass` (run the handler with no
   protection), `Respond` (send this response, do not run the handler) or `Proceed` (run the
   handler).
2. After `Proceed`, run the handler, then give its status, headers and body to `finish`.
3. When the handler throws an exception, call `abort`. It releases the key, so a retry runs the
   handler again.

```java
IdempotencyEngine engine = new IdempotencyEngine(EngineOptions.builder(new MemoryStore())
    .requiredPaths(List.of("/required"))
    .build());

Begin begin = engine.begin(EngineRequest.builder()
    .method("POST")
    .path("/orders")
    .target("/orders?source=web")
    .key(request.header("Idempotency-Key"))
    .contentType(request.header("Content-Type"))
    .scope(() -> Scopes.defaultScope(user, request.header("Authorization")))
    .body(request::bodyBytes)
    .build());

switch (begin) {
  case Begin.Pass pass -> runHandler();
  case Begin.Respond respond -> send(respond.response());
  case Begin.Proceed proceed -> {
    SavedResponse response;
    try {
      response = runHandler();
    } catch (RuntimeException e) {
      engine.abort(proceed.ticket());
      throw e;
    }
    engine.finish(proceed.ticket(), response);
    send(response);
  }
}
```

## Options

`EngineOptions.builder(store)` has the options of the protocol, with its defaults.

| Option             | Default         | What it does                                                                         |
| ------------------ | --------------- | ------------------------------------------------------------------------------------ |
| `store`            | (required)      | The store of the records.                                                            |
| `methods`          | `POST`, `PATCH` | The methods to protect.                                                              |
| `required`         | `false`         | `true`, a list of paths (`requiredPaths`), or a function of the path and the method. |
| `ttl`              | 24 hours        | How long a completed record stays.                                                   |
| `lockTimeout`      | 60 seconds      | How long an in-flight record stays when its request does not finish.                 |
| `saveServerErrors` | `false`         | Saves a 5xx response too. A 408, a 425 and a 429 always release the key.             |
| `maxBodyBytes`     | 10 MiB          | A bigger request body passes with no protection.                                     |
| `maxResponseBytes` | 1 MiB           | A bigger response is replayed with an empty body.                                    |
| `saveHeaders`      | (none)          | More response headers to keep. `Set-Cookie` is never kept.                           |
| `onEvent`          | warnings only   | Gets each event. The default writes `too-large` and `anonymous-scope` as warnings.   |

## Stores

`IdempotencyStore` has three methods: `claim` (atomic), `complete` and `release`. This module has
`MemoryStore`. The starter has `RedisStore` and `JdbcStore`.

The test fixtures of this module (`testFixtures`) have `StoreContract`, the shared test suite of
a store. A new store passes it: first claim wins, in flight, completed, release, lock expiry, ttl
expiry, an old token, and 50 claims of one key at the same time.
