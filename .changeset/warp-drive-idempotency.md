---
'@ember-formwright/warp-drive': minor
---

Send the Idempotency-Key of a form save. `warpDriveAdapter` gives the key to `record.save({ adapterOptions: { idempotencyKey } })`. `idempotentAdapter(JSONAPIAdapter)` makes a legacy adapter send it as the `Idempotency-Key` header. `idempotencyHandler` is a request handler for the request builders: it keeps the header that `@onSubmit` sets. Both retry a 409 `in-progress` after `Retry-After`, 3 times at most, and throw each problem of the protocol as an `IdempotencyError`, so a 422 `key-reused` shows its message in `<f.Errors>`.
