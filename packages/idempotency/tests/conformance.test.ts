// The conformance suite against the Hono app, in this process: with the memory store, and with
// the Redis store (node-redis) and the SQL store (pg) when their variables are set.
import { describeApp } from './conformance/describe-app.ts'
import { serve } from './conformance/hono.ts'

describeApp('Hono', ['memory', 'node-redis', 'pg'], serve)
