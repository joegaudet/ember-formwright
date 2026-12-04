// NFR-1 of the plan: the time that the middleware adds at the 95th percentile.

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
