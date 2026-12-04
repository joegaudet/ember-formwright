---
'@ember-formwright/idempotency': minor
---

Add `@ember-formwright/idempotency`, the server part of idempotent submits. It follows the IETF `Idempotency-Key` draft (revision 09). A POST or a PATCH with a key runs one time. A retry with the same key and body gets the saved response with `Idempotent-Replayed: true`. A retry while the first request runs gets 409, and a key with another body gets 422. The package has the engine that each Node middleware uses, `idempotency()` for Hono, `withIdempotency` for a Fetch API handler (Bun, Deno, Workers), and `MemoryStore`.
