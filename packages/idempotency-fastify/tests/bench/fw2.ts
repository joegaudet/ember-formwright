// The FW-2 upload app on Fastify 5, with @fastify/multipart. The handler hashes the file as it
// streams. `bench/fw2.ts` of the conformance package starts it:
// node packages/idempotency-fastify/tests/bench/fw2.ts 0
import { createHash } from 'node:crypto'
import Fastify from 'fastify'
import multipart from '@fastify/multipart'
import { MemoryStore } from '@ember-formwright/idempotency'
import { idempotency } from '../../src/index.ts'
import { FW2_OPTIONS, ready } from '../../../idempotency-conformance/bench/fw2-app.ts'

const app = Fastify()
await app.register(idempotency, { ...FW2_OPTIONS, store: new MemoryStore() })
await app.register(multipart, { limits: { fileSize: 64 * 1024 * 1024 } })
app.post('/upload', async (request, reply) => {
  const file = await request.file()
  const hash = createHash('sha256')
  let size = 0
  for await (const chunk of file?.file ?? []) {
    hash.update(chunk as Buffer)
    size += (chunk as Buffer).byteLength
  }
  reply.code(201)
  return { size, sha256: hash.digest('hex') }
})
const url = await app.listen({ port: Number(process.argv[2] ?? 0), host: '127.0.0.1' })
ready(Number(new URL(url).port))
