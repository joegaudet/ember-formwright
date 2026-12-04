---
'@ember-formwright/idempotency-fastify': minor
---

Add `@ember-formwright/idempotency-fastify`. `await app.register(idempotency, { store })` runs each POST and PATCH of a Fastify 5 app one time. The plugin adds `preParsing` and `preHandler` hooks to each route after it, and saves the payload in `onSend`. The body parsers and `@fastify/multipart` need no change. The default scope is `request.user`, and the events go to `app.log`.
