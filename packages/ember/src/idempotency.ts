import { tracked } from '@glimmer/tracking'

/** Each problem type of the protocol is a section of this guide page. */
const PROBLEM_PAGE = 'idempotency.md#'

/** What a save gets as its second argument: `@onSubmit` and `ModelAdapter.save`. */
export interface SaveContext {
  /**
   * The key of this save. Each retry of the same payload gets the same key. The form makes
   * the key when the save reads it, with `crypto.randomUUID`: a secure context only.
   */
  readonly idempotencyKey: string
}

/**
 * The Idempotency-Key of one form. The form takes it at a save, keeps it while saves of the
 * same payload fail, and drops it after a success, a reset, a change or a 422 problem.
 */
export class SubmissionKey {
  /** The key that the next save sends, or `undefined` before the first save. */
  @tracked current: string | undefined

  /** The current key, or a new version 4 UUID from `crypto.randomUUID` (HTTPS or localhost). */
  take(): string {
    return (this.current ??= crypto.randomUUID())
  }

  /** Forgets the key, so the next save gets a new one. */
  drop(): void {
    this.current = undefined
  }
}

/**
 * The request header for a key, with the value as a Structured Field string:
 * `{ 'Idempotency-Key': '"8e03978e-…"' }`.
 */
export const idempotencyHeaders = (key: string): Record<string, string> => ({
  'Idempotency-Key': `"${key}"`,
})

/** A problem of the Idempotency Protocol: the server refused the key of a save. */
export class IdempotencyError extends Error {
  override name = 'IdempotencyError'
  /** The problem type: a link to its section of the guide, `…/idempotency.md#key-reused`. */
  declare readonly type: string
  /**
   * The HTTP status: 400 for a missing or bad key, 409 while the first request runs, and 422
   * for a key that went with a different payload (`key-reused`).
   */
  declare readonly status: number
  /** The seconds that a `Retry-After` header asks for: a number above 0, else `undefined`. */
  declare readonly retryAfter: number | undefined

  constructor(type: string, status: number, title?: string, retryAfter?: number) {
    super(title)
    this.type = type
    this.status = status
    this.retryAfter = retryAfter
  }

  /**
   * Reads a response. It does not use up the body.
   *
   * @returns The error for a problem of the protocol (its type is a section of the guide page
   * `idempotency.md`), else `null`.
   */
  static async from(response: Response): Promise<IdempotencyError | null> {
    const body = (await response
      .clone()
      .json()
      .catch(() => undefined)) as { type?: string; title?: string } | undefined
    // String() also turns a missing or a non-string type into text that does not match.
    return String(body?.type).includes(PROBLEM_PAGE)
      ? new IdempotencyError(
          body!.type!,
          response.status,
          body!.title,
          Number(response.headers.get('retry-after')) || undefined,
        )
      : null
  }
}
