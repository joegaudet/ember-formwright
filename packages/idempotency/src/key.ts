/** The name of the request header. */
export const IDEMPOTENCY_HEADER = 'Idempotency-Key'

/**
 * The published format of a key: 16 to 255 characters from `A-Z`, `a-z`, `0-9`, `.`, `_`, `:`
 * and `-`. A UUID matches it.
 */
export const KEY_PATTERN = /^[A-Za-z0-9._:-]{16,255}$/

/** The result of {@link parseKey}. */
export type KeyResult =
  | { readonly result: 'valid'; readonly key: string }
  | { readonly result: 'missing' }
  | { readonly result: 'invalid' }

const QUOTED = /^"([^"\\]*)"$/

/**
 * Reads the value of the `Idempotency-Key` header. The value is a Structured Field string
 * (`"8e03978e-…"`) or, as Stripe clients send it, a bare token. The vectors in
 * `protocol/vectors/keys.json` define each case.
 *
 * @param header - The field value after the framework joins repeated lines, or `null` when
 *   the request has no such header.
 * @returns `valid` with the key, `missing` for no value, or `invalid`.
 */
export function parseKey(header: string | null | undefined): KeyResult {
  if (header === null || header === undefined) return { result: 'missing' }
  const value = header.replace(/^[ \t]+|[ \t]+$/g, '')
  if (value === '') return { result: 'missing' }
  const candidate = QUOTED.exec(value)?.[1] ?? value
  return KEY_PATTERN.test(candidate) ? { result: 'valid', key: candidate } : { result: 'invalid' }
}
