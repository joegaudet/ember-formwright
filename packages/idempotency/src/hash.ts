const encoder = new TextEncoder()

/**
 * The hex SHA-256 of a string (as UTF-8) or of bytes. It uses Web Crypto, so it runs in Node,
 * Bun, Deno and Workers.
 *
 * @param input - The text or the bytes to hash.
 * @returns 64 lower-case hex characters.
 */
export async function sha256Hex(input: string | Uint8Array): Promise<string> {
  const bytes = input instanceof Uint8Array ? input : encoder.encode(input)
  const digest = await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>)
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** @internal */
export function utf8(text: string): Uint8Array {
  return encoder.encode(text)
}

/** @internal */
export function concat(chunks: readonly Uint8Array[]): Uint8Array {
  let length = 0
  for (const chunk of chunks) length += chunk.byteLength
  const out = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}
