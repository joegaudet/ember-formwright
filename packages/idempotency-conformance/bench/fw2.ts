// FW-2 of the idempotent submits plan: can each framework hash the body and still give it to
// the handler? For each Node.js framework, the bench sends 15 multipart POSTs of a 10 MiB file,
// without a key and with a new key each time. Each mode runs in a new server process.
//
//   node packages/idempotency-conformance/bench/fw2.ts [express] [koa] [fastify] [nest]
//
// It prints the median time of the 15 requests, and the peak RSS of the server over its RSS
// before the first upload. It reads the memory from /proc, so it runs on Linux only. Each
// upload app sends back the size and the SHA-256 of the file that its handler got, and the bench
// checks them. With a key, a last request with the same key must get a replay: then the
// middleware hashed the body and saved the response.
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { FW2_FILE_BYTES, summary } from './fw2-app.ts'
import type { FileSummary } from './fw2-app.ts'

const FRAMEWORKS = ['express', 'koa', 'fastify', 'nest'] as const
type Framework = (typeof FRAMEWORKS)[number]
type Mode = 'without key' | 'with key'
const RUNS = 15
const root = new URL('../../../', import.meta.url)

/** One row of the result. */
interface Row {
  readonly framework: Framework
  readonly mode: Mode
  readonly medianMs: number
  readonly peakOverMiB: number
  readonly whole: boolean
  readonly hashed: boolean | null
}

/** A value of /proc/<pid>/status, in KiB. */
function status(pid: number, field: 'VmRSS' | 'VmHWM'): number {
  const line = readFileSync(`/proc/${pid}/status`, 'utf8')
    .split('\n')
    .find(row => row.startsWith(`${field}:`))
  return Number(line?.split(/\s+/)[1] ?? Number.NaN)
}

/** Starts an upload app, and waits for the line with its port. */
async function start(framework: Framework): Promise<{ child: ChildProcess; url: string }> {
  const app = `packages/idempotency-${framework}/tests/bench/fw2.ts`
  const child = spawn(process.execPath, [app, '0'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const lines = createInterface({ input: child.stdout as NodeJS.ReadableStream })
  for await (const line of lines) {
    const match = /^fw2-listening (\d+)$/.exec(line)
    if (match) return { child, url: `http://127.0.0.1:${match[1]}/upload` }
  }
  throw new Error(`The ${framework} upload app stopped before it listened.`)
}

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)] as number
}

async function run(
  framework: Framework,
  mode: Mode,
  body: Uint8Array<ArrayBuffer>,
  type: string,
  file: FileSummary,
): Promise<Row> {
  const { child, url } = await start(framework)
  const pid = child.pid as number
  try {
    const before = status(pid, 'VmRSS')
    // Resets the peak of the process to its RSS now, where the kernel lets the bench do it.
    try {
      writeFileSync(`/proc/${pid}/clear_refs`, '5')
    } catch {
      // The peak then includes the start of the app.
    }
    const send = (key?: string) =>
      fetch(url, {
        method: 'POST',
        headers: { 'content-type': type, ...(key === undefined ? {} : { 'idempotency-key': key }) },
        body,
      })
    const times: number[] = []
    let whole = true
    let key: string | undefined
    for (let i = 0; i < RUNS; i += 1) {
      key = mode === 'with key' ? `"fw2-${randomUUID()}"` : undefined
      const started = performance.now()
      const response = await send(key)
      const got = (await response.json()) as FileSummary
      times.push(performance.now() - started)
      whole &&= response.status === 201 && got.size === file.size && got.sha256 === file.sha256
    }
    const peak = status(pid, 'VmHWM')
    const hashed =
      key === undefined ? null : (await send(key)).headers.get('idempotent-replayed') === 'true'
    return {
      framework,
      mode,
      medianMs: median(times),
      peakOverMiB: (peak - before) / 1024,
      whole,
      hashed,
    }
  } finally {
    child.kill()
  }
}

const chosen = process.argv
  .slice(2)
  .filter((name): name is Framework => FRAMEWORKS.includes(name as Framework))
const frameworks = chosen.length > 0 ? chosen : FRAMEWORKS

const bytes = new Uint8Array(FW2_FILE_BYTES).map((_, i) => i % 251)
const form = new FormData()
form.set('note', 'oak')
form.set('file', new Blob([bytes]), 'table.bin')
const request = new Request('http://127.0.0.1/', { method: 'POST', body: form })
const type = request.headers.get('content-type') as string
const body = new Uint8Array(await request.arrayBuffer())
const file = summary(bytes)

console.log(
  `FW-2: ${RUNS} multipart POSTs of ${FW2_FILE_BYTES} bytes (body ${body.byteLength} bytes) each`,
)
console.log(
  '| Framework | Mode | Median (ms) | Peak RSS over start (MiB) | Whole file | Hashed and saved |',
)
console.log('| --- | --- | ---: | ---: | --- | --- |')
let failed = false
for (const framework of frameworks) {
  for (const mode of ['without key', 'with key'] as const) {
    const row = await run(framework, mode, body, type, file)
    failed ||= !row.whole || row.hashed === false
    const hashed = row.hashed === null ? 'n/a' : row.hashed ? 'yes' : 'NO'
    console.log(
      `| ${row.framework} | ${row.mode} | ${row.medianMs.toFixed(1)} | ${row.peakOverMiB.toFixed(1)} | ${row.whole ? 'yes' : 'NO'} | ${hashed} |`,
    )
  }
}
process.exitCode = failed ? 1 : 0
