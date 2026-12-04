#!/usr/bin/env node
// pnpm conformance [--server <name>]… [--bench] [--url <url> --profile <profile>]
//
// Starts each app of servers.d with each profile and runs the suite over HTTP. An entry whose
// `requires` variables are not set is skipped. --url runs the suite against an app that runs
// already. --bench also measures NFR-1 of the plan on the default profile.
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { PROFILES, profileFrom } from './app.ts'
import { bench } from './bench.ts'
import { readServers, runCases, startServer } from './runner.ts'
import type { CaseResult } from './runner.ts'

const { values } = parseArgs({
  options: {
    server: { type: 'string', multiple: true },
    bench: { type: 'boolean', default: false },
    url: { type: 'string' },
    profile: { type: 'string' },
    'bench-limit': { type: 'string' },
  },
})

const root = join(import.meta.dirname, '../../..')
let failed = false

function report(name: string, results: CaseResult[], seconds: number) {
  const bad = results.filter(r => r.error !== undefined)
  console.log(
    `${name}  ${results.length - bad.length} passed  ${bad.length} failed  (${seconds.toFixed(1)} s)`,
  )
  for (const r of bad)
    console.log(`  ✖ [${r.profile}] ${r.name}\n    ${r.error?.replaceAll('\n', '\n    ')}`)
  if (bad.length > 0) failed = true
}

async function runBench(name: string, url: string, limit: number) {
  const result = await bench(url)
  const line = `${name}  bench: p95 added ${result.added.toFixed(2)} ms (with a key ${result.withKey.toFixed(2)} ms, with no key ${result.withoutKey.toFixed(2)} ms, limit ${limit} ms)`
  console.log(line)
  if (result.added > limit) failed = true
}

const limit = Number(values['bench-limit'] ?? 2)

if (values.url) {
  const profile = profileFrom(values.profile)
  const start = performance.now()
  report(values.url, await runCases(values.url, profile), (performance.now() - start) / 1_000)
  if (values.bench && profile === 'default') await runBench(values.url, values.url, limit)
} else {
  const entries = readServers(join(import.meta.dirname, '../servers.d')).filter(
    e => !values.server || values.server.includes(e.name),
  )
  if (values.server) {
    for (const name of values.server) {
      if (!entries.some(e => e.name === name)) {
        console.log(`${name}  no such entry in servers.d`)
        failed = true
      }
    }
  }
  for (const entry of entries) {
    const missing = (entry.requires ?? []).filter(name => !process.env[name])
    if (missing.length > 0) {
      console.log(`${entry.name}  skipped (${missing.join(', ')} not set)`)
      continue
    }
    const start = performance.now()
    const results: CaseResult[] = []
    for (const profile of entry.profiles ?? PROFILES) {
      let app
      try {
        app = await startServer(entry, profile, root)
      } catch (error) {
        console.log(`${entry.name}  did not start with the ${profile} profile\n${String(error)}`)
        failed = true
        break
      }
      try {
        results.push(...(await runCases(entry.url, profile)))
        if (values.bench && profile === 'default') await runBench(entry.name, entry.url, limit)
      } finally {
        if (results.some(r => r.error)) console.log(app.output())
        await app.stop()
      }
    }
    report(entry.name, results, (performance.now() - start) / 1_000)
  }
}

process.exit(failed ? 1 : 0)
