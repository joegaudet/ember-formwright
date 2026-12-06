import { IdempotencyEngine } from './engine.ts'
import type { EngineOptions } from './engine.ts'
import { handleFetch } from './fetch.ts'

/** The members of a Hono `Context` that the middleware uses. */
export interface HonoContextLike {
  /** The request. */
  readonly req: { readonly raw: Request }
  /** The response. The middleware sets it after the handler. */
  res: Response
}

/** The options of {@link idempotency}. */
export interface HonoIdempotencyOptions<
  C extends HonoContextLike = HonoContextLike,
> extends EngineOptions {
  /**
   * The principal of a request, for example `c => c.get('user')?.id`. With no value, the
   * scope is a hash of the `Authorization` header, else `anonymous`.
   */
  readonly scope?: (c: C) => string | null | undefined | Promise<string | null | undefined>
}

/**
 * A Hono middleware that runs each POST and PATCH with an `Idempotency-Key` one time. It
 * works on each runtime of Hono: Node, Bun, Deno and Workers.
 *
 * @example
 * ```ts
 * app.use('*', idempotency({ store: new MemoryStore(), required: ['/payments'] }))
 * ```
 *
 * @param options - The store and the options. Give the type of your `Context` to read it in
 *   `scope`: `idempotency<Context<Env>>({ … })`.
 * @returns The middleware.
 */
export function idempotency<C extends HonoContextLike = HonoContextLike>(
  options: HonoIdempotencyOptions<C>,
): (c: C, next: () => Promise<void>) => Promise<Response | void> {
  const engine = new IdempotencyEngine(options)
  const scope = options.scope
  return async (c, next) => {
    let ran = false
    const response = await handleFetch(
      engine,
      c.req.raw,
      () => scope?.(c),
      async () => {
        ran = true
        await next()
        return c.res
      },
    )
    // After next(), Hono ignores a returned response: the middleware must set c.res.
    if (ran) c.res = response
    else return response
  }
}
