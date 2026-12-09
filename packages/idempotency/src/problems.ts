import { utf8 } from './hash.ts'
import type { SavedResponse } from './store.ts'

/** The base of each problem type: the guide page. */
export const PROBLEM_TYPE_BASE =
  'https://ember-workbench.dev/formwright/guide/going-further/idempotency.md'

/** The name of a problem of the protocol. */
export type ProblemName = 'missing-key' | 'invalid-key' | 'in-progress' | 'key-reused'

/** An RFC 9457 problem body. */
export interface ProblemDetails {
  /** A link to the guide section of the problem. */
  readonly type: string
  /** The title of the draft example. */
  readonly title: string
  /** The HTTP status. */
  readonly status: number
  /** The detail of the draft example. */
  readonly detail: string
}

const problem = (name: ProblemName, status: number, title: string, detail: string) => ({
  type: `${PROBLEM_TYPE_BASE}#${name}`,
  title,
  status,
  detail,
})

/**
 * The four problems. The title and the detail of `missing-key`, `in-progress` and
 * `key-reused` are the text of draft-ietf-httpapi-idempotency-key-header-09, section 2.7.
 */
export const PROBLEMS: Readonly<Record<ProblemName, ProblemDetails>> = {
  'missing-key': problem(
    'missing-key',
    400,
    'Idempotency-Key is missing',
    'This operation is idempotent and it requires correct usage of Idempotency Key.',
  ),
  'invalid-key': problem(
    'invalid-key',
    400,
    'Idempotency-Key is not valid',
    'An Idempotency-Key is a string of 16 to 255 characters from A-Z, a-z, 0-9, ".", "_", ":" and "-".',
  ),
  'in-progress': problem(
    'in-progress',
    409,
    'A request is outstanding for this Idempotency-Key',
    'A request with the same Idempotency-Key for the same operation is being processed or is outstanding.',
  ),
  'key-reused': problem(
    'key-reused',
    422,
    'Idempotency-Key is already used',
    'This operation is idempotent and it requires correct usage of Idempotency Key. Idempotency Key must not be reused across different payloads of this operation.',
  ),
}

/**
 * The response of a problem: its status, `application/problem+json`, `Content-Language: en`,
 * `Retry-After: 1` for `in-progress`, and the JSON body.
 *
 * @param name - The problem.
 * @returns The response for the adapter to write.
 */
export function problemResponse(name: ProblemName): SavedResponse {
  const details = PROBLEMS[name]
  const headers: Array<[string, string]> = [
    ['content-type', 'application/problem+json'],
    ['content-language', 'en'],
  ]
  if (name === 'in-progress') headers.push(['retry-after', '1'])
  return { status: details.status, headers, body: utf8(JSON.stringify(details)) }
}
