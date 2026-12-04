// A stand-in for a conformance app that answers for a short time after SIGTERM, as a server
// that outlives its shell does. The runner tests use it:
//
//   node slow-exit.ts <port> <milliseconds after SIGTERM>
import { createServer } from 'node:http'

const port = Number(process.argv[2])
const linger = Number(process.argv[3] ?? 500)
const server = createServer((_request, response) => response.end('ok'))
server.listen(port, '127.0.0.1')
process.on('SIGTERM', () => setTimeout(() => process.exit(0), linger))
