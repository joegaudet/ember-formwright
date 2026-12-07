import { isArray, isObject as isAnyObject, isPlainObject, isString } from '@sindresorhus/is'
import { Validator, type OutputUnit, type Schema, type SchemaDraft } from '@cfworker/json-schema'
import type { StandardSchemaV1 } from '@standard-schema/spec'
import { format, translate, type Message } from '@ember-formwright/ember'
import { messages } from './messages.ts'

/** The JSON Schema dialects that `jsonSchema()` reads. */
export type Draft = '2020-12' | '7'

/** One failed rule, before it becomes the text of an issue. */
export interface JsonSchemaIssue {
  /** The keyword that failed: `minLength`, `required`, `format`... */
  keyword: string
  /** The path of the field, from the root of the value: `['tags', 1]`. */
  path: (string | number)[]
  /** The value of the keyword in the schema: `2` for `minLength: 2`. */
  limit: unknown
  /** The English text of the validator library. */
  error: string
}

/** The options of `jsonSchema()`. */
export interface JsonSchemaOptions {
  /** The dialect. Default: the `$schema` of the schema, else 2020-12. */
  draft?: Draft
  /**
   * The text of an issue. Return `undefined` to keep the built-in message.
   * The built-in messages are in `@ember-formwright/json-schema/messages`.
   */
  message?: (issue: JsonSchemaIssue) => string | undefined
  /**
   * An object with an owner (a component or a service). With it, the app's translator
   * (`translator:main`) translates the built-in messages.
   */
  context?: object
}

type JsonObject = Record<string, unknown>

const isObject = (value: unknown): value is JsonObject => isPlainObject(value)

function draftOf(schema: unknown, draft?: Draft): SchemaDraft {
  if (draft) return draft
  const uri = isObject(schema) ? schema['$schema'] : undefined
  return isString(uri) && uri.includes('draft-07') ? '7' : '2020-12'
}

/** The segments of a JSON pointer (`#/properties/a~1b`), unescaped. */
function segments(pointer: string): string[] {
  const path = pointer.replace(/^#/, '')
  if (path === '' || path === '/') return []
  return path
    .slice(1)
    .split('/')
    .map(part => decodeURIComponent(part).replaceAll('~1', '/').replaceAll('~0', '~'))
}

/** The node at a pointer of the schema. A `$ref` segment follows the local reference. */
function schemaAt(root: unknown, pointer: string): unknown {
  let node: unknown = root
  for (const part of segments(pointer)) {
    if (!isObject(node) && !isArray(node)) return undefined
    const next: unknown = (node as JsonObject)[part]
    if (part === '$ref' && isString(next) && next.startsWith('#')) {
      node = schemaAt(root, next)
    } else {
      node = next
    }
  }
  return node
}

/** The value at a pointer of the instance. */
function valueAt(root: unknown, pointer: string): unknown {
  let node: unknown = root
  for (const part of segments(pointer)) {
    if (!isAnyObject(node)) return undefined
    node = (node as JsonObject)[part]
  }
  return node
}

/** An instance location (`#/tags/1`) as a path (`['tags', 1]`). */
function pathOf(location: string): (string | number)[] {
  return segments(location).map(part => (/^\d+$/.test(part) ? Number(part) : part))
}

/** A unit is a wrapper when another unit fails inside its keyword. */
function isAncestor(unit: OutputUnit, of: OutputUnit): boolean {
  return of.keywordLocation.startsWith(`${unit.keywordLocation}/`)
}

/**
 * When a `oneOf` or `anyOf` fails, the library reports the errors of each branch. Keep the
 * branch with the fewest errors: it is the one that the user most likely meant.
 */
function closestBranches(units: OutputUnit[]): OutputUnit[] {
  const choices = units.filter(u => u.keyword === 'oneOf' || u.keyword === 'anyOf')
  let kept = units
  for (const choice of choices) {
    const branchOf = (unit: OutputUnit): number | undefined => {
      const prefix = `${choice.keywordLocation}/`
      if (!unit.keywordLocation.startsWith(prefix)) return undefined
      const index = Number(unit.keywordLocation.slice(prefix.length).split('/')[0])
      return Number.isInteger(index) ? index : undefined
    }
    const counts = new Map<number, number>()
    // Count leaf errors only: a wrapper (`properties`) of a branch is not a mistake of its own.
    const leaves = kept.filter(unit => !kept.some(other => isAncestor(unit, other)))
    for (const unit of leaves) {
      const branch = branchOf(unit)
      if (branch !== undefined) counts.set(branch, (counts.get(branch) ?? 0) + 1)
    }
    if (counts.size === 0) continue
    const best = [...counts].sort((a, b) => a[1] - b[1] || a[0] - b[0])[0]![0]
    kept = kept.filter(unit => {
      const branch = branchOf(unit)
      return branch === undefined || branch === best
    })
  }
  return kept
}

function limitOf(schema: unknown, unit: OutputUnit): unknown {
  // shortcut: @cfworker/json-schema 4.1 spells this keyword location "dependantRequired"; remove
  // the replace when the library reports "dependentRequired".
  const location =
    unit.keyword === 'dependentRequired'
      ? unit.keywordLocation.replace(/dependantRequired$/, 'dependentRequired')
      : unit.keywordLocation
  return schemaAt(schema, location)
}

/** The issues of one unit: `required` and `dependentRequired` give one for each missing property. */
function issuesOf(schema: unknown, value: unknown, unit: OutputUnit): JsonSchemaIssue[] {
  const at = pathOf(unit.instanceLocation)
  const limit = limitOf(schema, unit)
  const instance = valueAt(value, unit.instanceLocation)
  const present = (key: string) => isObject(instance) && instance[key] !== undefined

  if (unit.keyword === 'required' && isArray(limit)) {
    return limit
      .filter((key): key is string => isString(key) && !present(key))
      .map(key => ({ keyword: 'required', path: [...at, key], limit, error: unit.error }))
  }
  if (unit.keyword === 'dependentRequired' && isObject(limit)) {
    return Object.entries(limit)
      .filter(([key]) => present(key))
      .flatMap(([, needed]) => (isArray(needed) ? needed : []))
      .filter((key): key is string => isString(key) && !present(key))
      .map(key => ({ keyword: 'required', path: [...at, key], limit, error: unit.error }))
  }
  return [{ keyword: unit.keyword, path: at, limit, error: unit.error }]
}

const FORMATS: Record<string, Message> = {
  email: messages.email,
  'idn-email': messages.email,
  uri: messages.uri,
  url: messages.uri,
  'uri-reference': messages.uri,
  date: messages.date,
  'date-time': messages.dateTime,
  time: messages.time,
}

const TYPES: Record<string, Message> = {
  string: messages.typeString,
  number: messages.typeNumber,
  integer: messages.typeInteger,
  boolean: messages.typeBoolean,
}

const BY_KEYWORD: Record<string, Message> = {
  required: messages.required,
  minLength: messages.minLength,
  maxLength: messages.maxLength,
  minimum: messages.minimum,
  maximum: messages.maximum,
  exclusiveMinimum: messages.exclusiveMinimum,
  exclusiveMaximum: messages.exclusiveMaximum,
  multipleOf: messages.multipleOf,
  minItems: messages.minItems,
  maxItems: messages.maxItems,
  uniqueItems: messages.uniqueItems,
  pattern: messages.pattern,
  enum: messages.choice,
  const: messages.choice,
  not: messages.not,
  oneOf: messages.oneOf,
}

/** The built-in message of an issue, and the values for its placeholders. */
function messageOf(issue: JsonSchemaIssue): [Message, Record<string, unknown>] {
  if (issue.keyword === 'format' && isString(issue.limit)) {
    return [FORMATS[issue.limit] ?? messages.format, { format: issue.limit }]
  }
  if (issue.keyword === 'type') {
    const types = isArray(issue.limit) ? issue.limit : [issue.limit]
    const type = types.find(t => t !== 'null')
    return [(isString(type) && TYPES[type]) || messages.invalid, {}]
  }
  const limit = issue.limit
  return [BY_KEYWORD[issue.keyword] ?? messages.invalid, { limit, count: limit }]
}

/**
 * A Standard Schema validator from a JSON Schema (2020-12 or draft-07), for a Formwright form's
 * `@validator`. It reports one issue for each failed rule, on the path of its field. A wrapper
 * keyword (`properties`, `items`, `$ref`...) gives no issue of its own. It uses no `eval`, so it
 * works under a strict Content Security Policy.
 */
export function jsonSchema<T = unknown>(
  schema: object | boolean,
  options: JsonSchemaOptions = {},
): StandardSchemaV1<T, T> {
  const validator = new Validator(schema as Schema, draftOf(schema, options.draft), false)
  const text = (issue: JsonSchemaIssue): string => {
    const custom = options.message?.(issue)
    if (custom !== undefined) return custom
    const [message, values] = messageOf(issue)
    return options.context ? translate(options.context, message, values) : format(message, values)
  }

  return {
    '~standard': {
      version: 1,
      vendor: 'formwright-json-schema',
      validate(value: unknown) {
        const result = validator.validate(value)
        if (result.valid) return { value: value as T }
        const units = closestBranches(result.errors)
        const leaves = units.filter(unit => !units.some(other => isAncestor(unit, other)))
        const seen = new Set<string>()
        const issues: StandardSchemaV1.Issue[] = []
        for (const issue of leaves.flatMap(unit => issuesOf(schema, value, unit))) {
          const message = text(issue)
          const key = `${issue.path.join('.')}\u0000${message}`
          if (seen.has(key)) continue
          seen.add(key)
          issues.push({ message, path: issue.path })
        }
        return { issues }
      },
    },
  }
}
