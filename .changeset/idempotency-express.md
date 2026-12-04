---
'@ember-formwright/idempotency-express': minor
---

Add `@ember-formwright/idempotency-express`. `app.use(idempotency({ store }))` runs each POST and PATCH of an Express 5 app one time. Mount it before the body parsers: it reads the raw body, then gives the same bytes to `express.json()`, multer and the handler. The default scope is `req.user`.
