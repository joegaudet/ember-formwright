// The helpers that the Redis store and the SQL store share. They use only Web APIs, so that
// the stores run on Node, Bun, Deno and Workers.

/**
 * A new random token: 32 hex characters, as the Go and Ruby stores make them.
 *
 * @returns The token.
 */
export function newToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}

/**
 * A time for Redis `PX` or for an expiry: whole milliseconds, 1 or more.
 *
 * @param ms - The time in milliseconds.
 * @returns The time, rounded up.
 */
export function milliseconds(ms: number): number {
  return Math.max(1, Math.ceil(ms))
}

/**
 * The text of a reply that a client gives as a string or as bytes.
 *
 * @param value - The reply.
 * @returns The text, from UTF-8.
 */
export function textOf(value: unknown): string {
  return value instanceof Uint8Array ? new TextDecoder().decode(value) : String(value)
}

/**
 * Encodes bytes as base64, with no `Buffer`.
 *
 * @param bytes - The bytes.
 * @returns The base64 text.
 */
export function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

/**
 * Decodes base64 text, with no `Buffer`.
 *
 * @param text - The base64 text.
 * @returns The bytes.
 */
export function fromBase64(text: string): Uint8Array {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/**
 * Reads the headers of a record: a JSON array of `[name, value]` pairs.
 *
 * @param value - The parsed JSON.
 * @returns The headers, or `undefined` when the value has another shape.
 */
export function headersOf(value: unknown): Array<readonly [string, string]> | undefined {
  if (!Array.isArray(value)) return undefined
  const headers: Array<readonly [string, string]> = []
  for (const pair of value as unknown[]) {
    if (!Array.isArray(pair) || pair.length !== 2) return undefined
    headers.push([String(pair[0]), String(pair[1])])
  }
  return headers
}
