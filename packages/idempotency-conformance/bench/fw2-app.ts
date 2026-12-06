// The shared parts of the FW-2 upload apps. Each Node.js middleware package has one upload app
// in `tests/bench/fw2.ts`, and `fw2.ts` in this folder starts it and sends the uploads.
import { createHash } from 'node:crypto'

/** The size of the file in each upload: 10 MiB. */
export const FW2_FILE_BYTES = 10 * 1024 * 1024

/**
 * The middleware options of the upload apps. The multipart body is a little more than the file,
 * so the limit is over the 10 MiB default. Then the middleware hashes each body with a key.
 */
export const FW2_OPTIONS = { maxBodyBytes: 16 * 1024 * 1024, onEvent: () => undefined }

/** What an upload app sends back: the size and the SHA-256 of the file that the handler got. */
export interface FileSummary {
  readonly size: number
  readonly sha256: string
}

/**
 * The size and the SHA-256 of a file.
 *
 * @param bytes - The file.
 * @returns The summary.
 */
export function summary(bytes: Uint8Array): FileSummary {
  return { size: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') }
}

/**
 * Tells the bench the port of the app. The bench reads this line on stdout.
 *
 * @param port - The port that the app listens on.
 */
export function ready(port: number): void {
  console.log(`fw2-listening ${port}`)
}
