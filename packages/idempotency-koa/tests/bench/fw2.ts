// The FW-2 upload app on Koa 3. Koa has no multipart parser of its own, so the handler uses
// the parser of the Fetch API. `bench/fw2.ts` of the conformance package starts it:
// node packages/idempotency-koa/tests/bench/fw2.ts 0
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import Koa from 'koa'
import { MemoryStore } from '@ember-formwright/idempotency'
import { idempotency } from '../../src/index.ts'
import { FW2_OPTIONS, ready, summary } from '../../../idempotency-conformance/bench/fw2-app.ts'

const app = new Koa()
app.use(idempotency({ ...FW2_OPTIONS, store: new MemoryStore() }))
app.use(async ctx => {
  const form = await new Response(Readable.toWeb(ctx.req) as ReadableStream, {
    headers: { 'content-type': ctx.get('content-type') },
  }).formData()
  const file = form.get('file') as File
  ctx.status = 201
  ctx.body = summary(new Uint8Array(await file.arrayBuffer()))
})
const server = app.listen(Number(process.argv[2] ?? 0), '127.0.0.1', () =>
  ready((server.address() as AddressInfo).port),
)
