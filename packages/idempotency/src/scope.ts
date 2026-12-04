import { sha256Hex } from './hash.ts'

/**
 * The default scope of a request: `user:<id>` for a signed-in user, else
 * `authorization:<SHA-256 of the Authorization header>`, else `anonymous`.
 *
 * @param user - The id of the user that the framework knows, if any.
 * @param authorization - The value of the `Authorization` header, if any.
 * @returns The scope string that {@link storeKey} joins with the key.
 */
export async function defaultScope(
  user?: string | null,
  authorization?: string | null,
): Promise<string> {
  if (user) return `user:${user}`
  if (authorization) return `authorization:${await sha256Hex(authorization)}`
  return 'anonymous'
}

/**
 * The id of the user that a framework gives, for {@link defaultScope}: the `id` of a user
 * object (Passport), else its `sub` claim (a JWT), else the value itself, for example a string.
 *
 * @param user - For example `req.user` in Express, or `ctx.state.user` in Koa.
 * @returns The id as a string, or `undefined` for no user, an empty id or an object id.
 */
export function userId(user: unknown): string | undefined {
  const record = user instanceof Object ? (user as { id?: unknown; sub?: unknown }) : undefined
  const id = record ? (record.id ?? record.sub) : user
  if (id === undefined || id === null || id === '' || id instanceof Object) return undefined
  return String(id)
}

/**
 * The key of a record in the store: the hex SHA-256 of the scope, the method, the path and
 * the key, with a line feed between each part. A store dump shows no client key.
 *
 * @param scope - The scope of the request ({@link defaultScope}).
 * @param method - The request method. It is put in upper case.
 * @param path - The request path as received, with no query string.
 * @param key - The parsed idempotency key.
 * @returns 64 lower-case hex characters.
 */
export function storeKey(
  scope: string,
  method: string,
  path: string,
  key: string,
): Promise<string> {
  return sha256Hex([scope, method.toUpperCase(), path, key].join('\n'))
}
