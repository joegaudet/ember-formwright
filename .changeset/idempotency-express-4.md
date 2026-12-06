---
'@ember-formwright/idempotency-express': minor
---

`@ember-formwright/idempotency-express` also works on Express 4. The peer range is `^4.22.0 || ^5.0.0`. Express 4 does not catch the rejection of an async handler. Give the error to `next(error)`, so that the 5xx of the error handler deletes the record.
