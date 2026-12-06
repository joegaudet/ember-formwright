// NFR-1 of the plan: the time that the middleware adds at the 95th percentile.
import type { ServerEntry } from './runner.ts'

/** The variables of the store services. An app that requires one has a store on a service. */
export const SERVICE_VARIABLES: readonly string[] = [
  'FW_IDEM_REDIS_URL',
  'FW_IDEM_POSTGRES_URL',
  'FW_IDEM_MYSQL_URL',
]

/**
 * The limits of NFR-1, in milliseconds: the time that the middleware can add at the 95th
 * percentile with a store in memory, and with a store on a service (Redis or SQL).
 */
export const BENCH_LIMITS = { memory: 2, service: 5 } as const

/**
 * The bench limit of an app: 5 ms when its entry requires a variable of
 * {@link SERVICE_VARIABLES}, else 2 ms.
 *
 * @param entry - The `servers.d` entry, or `undefined` for an app at a URL.
 * @param override - The value of `--bench-limit`. It wins over each default.
 * @returns The limit in milliseconds.
 */
export function benchLimit(
  entry: Pick<ServerEntry, 'requires'> | undefined,
  override?: number,
): number {
  if (override !== undefined) return override
  const service = entry?.requires?.some(name => SERVICE_VARIABLES.includes(name)) ?? false
  return service ? BENCH_LIMITS.service : BENCH_LIMITS.memory
}

/** The result of {@link bench}. */
export interface BenchResult {
  /** The 95th percentile with a new key for each request, in milliseconds. */
  readonly withKey: number
  /** The 95th percentile with no key, so with no protection, in milliseconds. */
  readonly withoutKey: number
  /** `withKey` minus `withoutKey`. */
  readonly added: number
}

const percentile95 = (times: number[]) => {
  const sorted = [...times].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)] ?? 0
}

/**
 * Sends the same POST with a body of 10 KiB, first with no key, then with a new key each time.
 * The app runs the `default` profile.
 *
 * @param url - The base URL of the app.
 * @param requests - The number of requests of each kind. The default is 1,000.
 * @returns The two percentiles and the added time.
 */
export async function bench(url: string, requests = 1_000): Promise<BenchResult> {
  const body = JSON.stringify({ note: 'x'.repeat(10 * 1024 - 11) })
  const run = async (key: () => string | undefined) => {
    const times: number[] = []
    for (let i = 0; i < requests; i++) {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      const value = key()
      if (value !== undefined) headers['Idempotency-Key'] = `"${value}"`
      const start = performance.now()
      const response = await fetch(`${url}/c/bench`, { method: 'POST', headers, body })
      await response.arrayBuffer()
      times.push(performance.now() - start)
    }
    return percentile95(times)
  }
  await run(() => undefined)
  const withoutKey = await run(() => undefined)
  const withKey = await run(() => crypto.randomUUID())
  return { withKey, withoutKey, added: withKey - withoutKey }
}
