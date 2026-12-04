import type { Claim, IdempotencyStore, SavedResponse } from './store.ts'

/** The options of {@link MemoryStore}. */
export interface MemoryStoreOptions {
  /** The clock, in milliseconds. Tests pass a fake one. The default is `Date.now`. */
  readonly now?: () => number
}

type Entry =
  | { state: 'in-flight'; fingerprint: string; token: string; expires: number }
  | { state: 'completed'; fingerprint: string; response: SavedResponse; expires: number }

const SWEEP_EVERY = 1_000

/**
 * A store in the memory of one process. A claim is atomic, because JavaScript runs it with no
 * `await` between the read and the write. Use it for tests and for an app with one process.
 */
export class MemoryStore implements IdempotencyStore {
  readonly #records = new Map<string, Entry>()
  readonly #now: () => number
  #lastSweep: number

  /** @param options - The clock. */
  constructor(options: MemoryStoreOptions = {}) {
    this.#now = options.now ?? Date.now
    this.#lastSweep = this.#now()
  }

  /** The number of records, including the expired ones that a sweep did not drop yet. */
  get size(): number {
    return this.#records.size
  }

  /** {@inheritDoc IdempotencyStore.claim} */
  claim(storeKey: string, fingerprint: string, lockTimeout: number): Promise<Claim> {
    const now = this.#now()
    this.#sweep(now)
    const entry = this.#records.get(storeKey)
    if (entry && entry.expires >= now) {
      return Promise.resolve(
        entry.state === 'in-flight'
          ? { outcome: 'in-flight', fingerprint: entry.fingerprint }
          : { outcome: 'completed', fingerprint: entry.fingerprint, response: entry.response },
      )
    }
    const token = crypto.randomUUID()
    this.#records.set(storeKey, {
      state: 'in-flight',
      fingerprint,
      token,
      expires: now + lockTimeout,
    })
    return Promise.resolve({ outcome: 'claimed', token })
  }

  /** {@inheritDoc IdempotencyStore.complete} */
  complete(storeKey: string, token: string, response: SavedResponse, ttl: number): Promise<void> {
    const entry = this.#records.get(storeKey)
    if (entry?.state === 'in-flight' && entry.token === token) {
      this.#records.set(storeKey, {
        state: 'completed',
        fingerprint: entry.fingerprint,
        response: {
          status: response.status,
          headers: response.headers.map(([name, value]) => [name, value] as const),
          body: response.body.slice(),
        },
        expires: this.#now() + ttl,
      })
    }
    return Promise.resolve()
  }

  /** {@inheritDoc IdempotencyStore.release} */
  release(storeKey: string, token: string): Promise<void> {
    const entry = this.#records.get(storeKey)
    if (entry?.state === 'in-flight' && entry.token === token) this.#records.delete(storeKey)
    return Promise.resolve()
  }

  #sweep(now: number) {
    if (now - this.#lastSweep < SWEEP_EVERY) return
    this.#lastSweep = now
    for (const [key, entry] of this.#records) if (entry.expires < now) this.#records.delete(key)
  }
}
