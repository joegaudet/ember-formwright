import { IdempotencyEngine, handleFetch } from '@ember-formwright/idempotency'
import type { EngineOptions } from '@ember-formwright/idempotency'

/** The options of {@link createIdempotency} and {@link withIdempotency}. */
export interface NextIdempotencyOptions extends EngineOptions {
  /**
   * The principal of a request, for example the id of the session user. With no value, the
   * scope is a hash of the `Authorization` header, else `anonymous`.
   */
  readonly scope?: (
    request: Request,
  ) => string | null | undefined | Promise<string | null | undefined>
}

/** A Next.js route handler: the request, then the context with `params`. */
export type RouteHandler<R extends Request, A extends unknown[]> = (
  request: R,
  ...rest: A
) => Response | Promise<Response>

/**
 * Makes one engine for many route files. Keep the result in a module, so that each route
 * shares the engine and the store.
 *
 * @example
 * ```ts
 * // lib/idempotent.ts
 * export const idempotent = createIdempotency({ store: new RedisStore(redis) })
 *
 * // app/orders/route.ts
 * export const POST = idempotent(async request => { … })
 * ```
 *
 * @param options - The store and the options.
 * @returns A function that wraps a route handler.
 */
export function createIdempotency(
  options: NextIdempotencyOptions,
): <R extends Request, A extends unknown[]>(
  handler: RouteHandler<R, A>,
) => (request: R, ...rest: A) => Promise<Response> {
  const engine = new IdempotencyEngine(options)
  const scope = options.scope ?? (() => undefined)
  return handler =>
    (request, ...rest) =>
      handleFetch(engine, request, scope, async () => handler(request, ...rest))
}

/**
 * Wraps one route handler, so that each POST and PATCH with an `Idempotency-Key` runs one time.
 * The handler keeps its type, so `NextRequest` and the `params` context pass through.
 *
 * @example
 * ```ts
 * export const POST = withIdempotency(createOrder, { store, required: true })
 * ```
 *
 * @param handler - The route handler.
 * @param options - The store and the options.
 * @returns The wrapped handler.
 */
export function withIdempotency<R extends Request, A extends unknown[]>(
  handler: RouteHandler<R, A>,
  options: NextIdempotencyOptions,
): (request: R, ...rest: A) => Promise<Response> {
  return createIdempotency(options)(handler)
}

export { MemoryStore } from '@ember-formwright/idempotency'
export type { IdempotencyStore } from '@ember-formwright/idempotency'
