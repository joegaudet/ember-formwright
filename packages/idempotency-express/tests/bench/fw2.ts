// The FW-2 upload app on Express 5, with multer. `bench/fw2.ts` of the conformance package
// starts it: node packages/idempotency-express/tests/bench/fw2.ts 0
import type { AddressInfo } from 'node:net'
import express from 'express'
import multer from 'multer'
import { MemoryStore } from '@ember-formwright/idempotency'
import { idempotency } from '../../src/index.ts'
import { FW2_OPTIONS, ready, summary } from '../../../idempotency-conformance/bench/fw2-app.ts'

const app = express()
app.use(idempotency({ ...FW2_OPTIONS, store: new MemoryStore() }))
app.post('/upload', multer().single('file'), (req, res) => {
  res.status(201).json(summary(req.file?.buffer ?? new Uint8Array(0)))
})
const server = app.listen(Number(process.argv[2] ?? 0), '127.0.0.1', () =>
  ready((server.address() as AddressInfo).port),
)
