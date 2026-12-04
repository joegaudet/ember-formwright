# @ember-formwright/idempotency-next

Runs each POST and PATCH of a Next.js route handler one time. A retry with the same
`Idempotency-Key` and the same body gets the first response again, with
`Idempotent-Replayed: true`. The rules are in
[@ember-formwright/idempotency](../idempotency/README.md).

```bash
npm install @ember-formwright/idempotency-next
```

Make one engine for the app, and wrap each route handler with it:

```ts
// lib/idempotent.ts
import { MemoryStore, createIdempotency } from '@ember-formwright/idempotency-next'

export const idempotent = createIdempotency({
  store: new MemoryStore(),
  scope: request => request.headers.get('x-user-id'),
})
```

```ts
// app/orders/route.ts
import { idempotent } from '@/lib/idempotent'

export const POST = idempotent(async (request: Request) => {
  const order = await createOrder(await request.json())
  return Response.json(order, { status: 201 })
})
```

`withIdempotency(handler, options)` wraps one handler with its own engine. The handler keeps
its type, so `NextRequest` and the `params` context pass through.

Use a Redis store or a SQL store in production. A serverless function and a second instance of
the app do not share a memory store. A Server Action cannot send the header, so this package is
for route handlers only.

## Versions

The package follows the route handler API of Next.js 15 and Next.js 16. It uses only the Fetch
API, so it does not depend on Next.js. CI runs the tests and the conformance app, which serves
the route handlers on Node.js, on Node.js 26 and on Node.js 24.
