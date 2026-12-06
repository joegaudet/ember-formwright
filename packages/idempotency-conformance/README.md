# @ember-formwright/idempotency-conformance

The HTTP conformance suite of the Formwright idempotency middlewares. It sends requests to a
conformance app and compares each answer with the Idempotency Protocol: the replays, the four
problems, the scope, the saved headers, the releases and the expiry.

In the repository, run the suite against each app of `servers.d`:

```bash
pnpm conformance
```

```bash
pnpm conformance --server hono --bench
```

`--bench` also measures the time that the middleware adds at the 95th percentile (NFR-1 of the
plan). The limit is 2 ms for an app with a store in memory, and 5 ms for an app with a Redis or
a SQL store. `--bench-limit <ms>` sets one limit for each app. `--url <url> --profile
<default|custom>` runs the suite against an app that runs already.

A new middleware ships a conformance app (FR-10 of the protocol page) and a file in
`servers.d` (see its README). In TypeScript, `conformanceHandler()` is the reference app and
`serveFetch()` serves a Fetch API handler on Node.
