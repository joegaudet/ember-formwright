// The conformance suite against the Next.js route handlers, in this process: with the memory
// store, and with the Redis store (ioredis) and the SQL store (mysql2) when their variables are
// set.
import { describeApp } from '../../idempotency/tests/conformance/describe-app.ts'
import { serve } from './conformance/next.ts'

describeApp('Next.js', ['memory', 'ioredis', 'mysql2'], serve)
