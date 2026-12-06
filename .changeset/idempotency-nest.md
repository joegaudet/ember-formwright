---
'@ember-formwright/idempotency-nest': minor
---

Add `@ember-formwright/idempotency-nest`. `IdempotencyModule.forRoot({ store })` adds an interceptor that runs each POST and PATCH of a NestJS 12 app one time. `@Idempotent()` requires a key on a route or a controller. Create the app with `rawBody: true`. The default scope is `req.user`, and the events go to the Nest `Logger`.
