---
'@ember-formwright/idempotency-koa': minor
---

Add `@ember-formwright/idempotency-koa`. `app.use(idempotency({ store }))` runs each POST and PATCH of a Koa 3 app one time. Mount it before the body parser: it reads the raw body, then gives the same bytes to the parser and the handler. It saves `ctx.body` as Koa sends it, also a stream. The default scope is `ctx.state.user`.
