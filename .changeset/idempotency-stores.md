---
'@ember-formwright/idempotency': minor
'@ember-formwright/idempotency-conformance': patch
---

Add `RedisStore` and `SqlStore` to `@ember-formwright/idempotency`, for an app with more than one process. `RedisStore` takes a node-redis or an ioredis client. A claim is one `SET` with `NX` and `PX`, and a Lua script compares the token. `SqlStore` takes a `pg` pool for PostgreSQL or a `mysql2/promise` pool for MySQL. `sqlSchema()` gives the SQL of the table, and `createTable()` runs it. `deleteExpired()` deletes the expired rows. The package still has no runtime dependency: you make the client. The Redis records and the PostgreSQL table are the same as in the Go, Ruby and C# stores.

`@ember-formwright/idempotency-conformance`: the bench limit is now 5 ms for an app whose entry requires a Redis or a SQL URL, and 2 ms for each other app. `--bench-limit` still sets one limit for each app. Between two profiles, the runner now waits until each process of the app exits and the port is closed. It does not start an app when another process answers on its port.
