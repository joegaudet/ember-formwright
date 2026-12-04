/** The defaults of the options. Each time is in milliseconds. */
export const DEFAULTS = {
  /** The methods that the middleware protects. */
  methods: ['POST', 'PATCH'],
  /** How long a completed record stays: 24 hours. */
  ttl: 86_400_000,
  /** How long an in-flight record stays: 60 seconds. */
  lockTimeout: 60_000,
  /** A bigger request body passes with no protection: 10 MiB. */
  maxBodyBytes: 10_485_760,
  /** A bigger response is replayed with an empty body: 1 MiB. */
  maxResponseBytes: 1_048_576,
} as const

/** The response headers that a record keeps. `saveHeaders` adds more. */
export const SAVED_HEADERS = [
  'content-type',
  'content-language',
  'location',
  'etag',
  'last-modified',
  'cache-control',
  'link',
] as const

/** The response headers that a record never keeps, also when `saveHeaders` names them. */
export const NEVER_SAVED_HEADERS = ['set-cookie', 'content-length', 'transfer-encoding'] as const

/** The header that marks a replay. */
export const REPLAYED_HEADER = ['Idempotent-Replayed', 'true'] as const

/**
 * What the middleware does with a record after the handler. A 5xx, a 408, a 425 and a 429
 * release the record, so that a retry runs the handler again. Each other status is saved.
 *
 * @param status - The status of the handler response.
 * @param saveServerErrors - Save a 5xx too, as Stripe does.
 * @returns `save` or `release`.
 */
export function saveDecision(status: number, saveServerErrors = false): 'save' | 'release' {
  if (status === 408 || status === 425 || status === 429) return 'release'
  if (status >= 500 && !saveServerErrors) return 'release'
  return 'save'
}

/**
 * The headers that a record keeps, from the headers of a response.
 *
 * @param headers - The name and the value of each response header.
 * @param saveHeaders - More names to keep, in any case.
 * @returns The kept headers, with lower-case names, in the order of the response.
 */
export function savedHeaders(
  headers: Iterable<readonly [string, string]>,
  saveHeaders: readonly string[] = [],
): Array<[string, string]> {
  const keep = new Set<string>([...SAVED_HEADERS, ...saveHeaders.map(name => name.toLowerCase())])
  for (const name of NEVER_SAVED_HEADERS) keep.delete(name)
  const out: Array<[string, string]> = []
  for (const [name, value] of headers) {
    const lower = name.toLowerCase()
    if (keep.has(lower)) out.push([lower, value])
  }
  return out
}

/**
 * Whether a record keeps the body of a response.
 *
 * @param bytes - The size of the body.
 * @param maxResponseBytes - The limit.
 * @returns `true` when the body is at the limit or under it.
 */
export function fitsResponseLimit(bytes: number, maxResponseBytes: number): boolean {
  return bytes <= maxResponseBytes
}
