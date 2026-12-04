---
'@ember-formwright/ember': minor
---

Give each save an Idempotency-Key. `@onSubmit` and `ModelAdapter.save` get a second argument, `{ idempotencyKey }`. A retry of the same data gets the same key, and a change, a reset or a success drops it. Each form of a tree has its own key. `f.state.idempotencyKey` reads the kept key. `idempotencyHeaders(key)` gives the header for `fetch`. `IdempotencyError.from(response)` reads a problem of the Idempotency Protocol. A 422 key-reused problem drops the key and shows `formwright.form.keyReused` in `<f.Errors>`. The key is made only when a save reads it, with `crypto.randomUUID` (HTTPS or `localhost`). A save with one parameter works as before.
