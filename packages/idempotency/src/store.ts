/** A response as the store keeps it and as the middleware replays it. */
export interface SavedResponse {
  /** The HTTP status. */
  readonly status: number
  /** The kept headers: lower-case names, in the order of the response. */
  readonly headers: ReadonlyArray<readonly [string, string]>
  /** The body. It is empty when the response was over `maxResponseBytes`. */
  readonly body: Uint8Array
}

/** The result of {@link IdempotencyStore.claim}. */
export type Claim =
  /** The caller owns the record and runs the handler. */
  | { readonly outcome: 'claimed'; readonly token: string }
  /** Another request runs the handler now. */
  | { readonly outcome: 'in-flight'; readonly fingerprint: string }
  /** A request finished, and the store has its response. */
  | {
      readonly outcome: 'completed'
      readonly fingerprint: string
      readonly response: SavedResponse
    }

/**
 * The place that keeps the records. `claim` is atomic. `complete` and `release` act only when
 * the token of the caller matches, so a request whose lock expired cannot overwrite a newer
 * one. Each time is in milliseconds.
 */
export interface IdempotencyStore {
  /**
   * Claims the record of a store key. When there is no live record, it writes an in-flight
   * record that expires after `lockTimeout`, and returns its token.
   *
   * @param storeKey - The hashed key of the record.
   * @param fingerprint - The fingerprint of the request.
   * @param lockTimeout - The time until the in-flight record expires.
   */
  claim(storeKey: string, fingerprint: string, lockTimeout: number): Promise<Claim>
  /**
   * Saves the response of a claimed record. The record expires after `ttl`.
   *
   * @param storeKey - The hashed key of the record.
   * @param token - The token of the claim.
   * @param response - The response to replay.
   * @param ttl - The time until the record expires.
   */
  complete(storeKey: string, token: string, response: SavedResponse, ttl: number): Promise<void>
  /**
   * Deletes a claimed record, so that the next request runs the handler.
   *
   * @param storeKey - The hashed key of the record.
   * @param token - The token of the claim.
   */
  release(storeKey: string, token: string): Promise<void>
}
