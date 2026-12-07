import { isArray, isNumber, isPlainObject, isString } from '@sindresorhus/is'
import { isDevelopingApp, macroCondition } from '@embroider/macros'
import { hasControl } from '@ember-formwright/ember'

/** A JSON Schema object, as the walker reads it. */
export type SchemaObject = Record<string, unknown>

/** The keys of `x-formwright`, and of each entry of `@hints`. */
export interface FieldHint {
  /** A control name. It wins over the control map. */
  control?: string
  label?: string
  hint?: string
  placeholder?: string
  /** Fields with an order come first, lowest first. The others keep the schema order. */
  order?: number
  /** The field does not render. Its value stays in the model. */
  hidden?: boolean
  /** A string with no `maxLength` renders as a textarea. */
  multiline?: boolean
}

/** Hints by the dotted path of the field: `address.city`. A list item field has no index: `lines.sku`. */
export type FieldHints = Record<string, FieldHint>

/** One option of a choice field. */
export interface FieldOption {
  value: unknown
  label: string
}

/** One property of a schema, as a form renders it. */
export interface FieldDescriptor {
  /** The property name. Its path in the form or item form that holds it. */
  key: string
  /** The dotted path from the root of the schema, with no list index: `lines.sku`. */
  path: string
  /** `field` for one value, `object` for a nested form, `list` for an array of objects. */
  kind: 'field' | 'object' | 'list'
  /** The schema of the property, with `$ref` and `allOf` resolved. */
  schema: SchemaObject
  label: string
  hint?: string
  placeholder?: string
  required: boolean
  /** The control names for a `field`, best first. `pickControl` takes the first registered one. */
  controls: string[]
  /** The options of a choice field: an `enum`, `const` branches, or an array of an `enum`. */
  options?: FieldOption[]
  /** The fields of an `object`, or of one item of a `list`. */
  fields?: FieldDescriptor[]
}

/** The options of `fieldsOf()`. */
export interface FieldsOfOptions {
  /** Hints by path. They win over `x-formwright` in the schema. */
  hints?: FieldHints
}

const isObject = (value: unknown): value is SchemaObject => isPlainObject(value)

/** The node at a local reference (`#/$defs/Address`). */
function at(root: SchemaObject, ref: string): SchemaObject | undefined {
  let node: unknown = root
  for (const raw of ref.replace(/^#\/?/, '').split('/').filter(Boolean)) {
    const part = decodeURIComponent(raw).replaceAll('~1', '/').replaceAll('~0', '~')
    node = isObject(node) ? node[part] : undefined
  }
  return isObject(node) ? node : undefined
}

/** A schema with its local `$ref` and its `allOf` merged in. */
export function resolveSchema(root: SchemaObject, node: unknown, depth = 0): SchemaObject {
  if (!isObject(node) || depth > 32) return {}
  let schema: SchemaObject = node
  const ref = schema['$ref']
  if (isString(ref) && ref.startsWith('#')) {
    const { $ref: _ref, ...siblings } = schema
    schema = { ...resolveSchema(root, at(root, ref), depth + 1), ...siblings }
  }
  const parts = schema['allOf']
  if (isArray(parts)) {
    const { allOf: _allOf, ...rest } = schema
    let merged: SchemaObject = {}
    for (const part of [...parts.map(p => resolveSchema(root, p, depth + 1)), rest]) {
      merged = {
        ...merged,
        ...part,
        properties: {
          ...(merged['properties'] as SchemaObject),
          ...(part['properties'] as SchemaObject),
        },
        required: [
          ...new Set([
            ...((merged['required'] as string[] | undefined) ?? []),
            ...((part['required'] as string[] | undefined) ?? []),
          ]),
        ],
      }
    }
    schema = merged
  }
  return schema
}

/** The types of a schema, with `null` left out. */
function typesOf(schema: SchemaObject): string[] {
  const type = schema['type']
  const types = isArray(type) ? type : isString(type) ? [type] : []
  return types.filter((t): t is string => isString(t) && t !== 'null')
}

/** `startsOn` or `billing_address` as `Starts on`, `Billing address`. */
export function sentenceCase(key: string): string {
  const words = key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** The options of a choice: `enum`, or `oneOf`/`anyOf` branches that each have a `const`. */
function optionsOf(schema: SchemaObject): FieldOption[] | undefined {
  const values = schema['enum']
  if (isArray(values)) return values.map(value => ({ value, label: sentenceCase(String(value)) }))
  const branches = schema['oneOf'] ?? schema['anyOf']
  if (
    isArray(branches) &&
    branches.length > 0 &&
    branches.every(b => isObject(b) && 'const' in b)
  ) {
    return (branches as SchemaObject[]).map(b => ({
      value: b['const'],
      label: isString(b['title']) ? b['title'] : sentenceCase(String(b['const'])),
    }))
  }
  return undefined
}

/** A choice of `count` options: a radio group, a select, or a combobox. */
function choiceControls(count: number): string[] {
  if (count <= 4) return ['radio', 'select']
  if (count <= 15) return ['select', 'native-select']
  return ['combobox', 'select']
}

const FORMATS: Record<string, string[]> = {
  date: ['date-picker', 'date'],
  'date-time': ['datetime', 'input'],
  time: ['time', 'input'],
  email: ['email', 'input'],
  'idn-email': ['email', 'input'],
  uri: ['url', 'input'],
  url: ['url', 'input'],
  color: ['color', 'input'],
}

function numberControls(schema: SchemaObject): string[] {
  const min = schema['minimum']
  const max = schema['maximum']
  const step = isNumber(schema['multipleOf']) ? schema['multipleOf'] : 1
  // A short range is easier to pick with a slider than to type.
  if (isNumber(min) && isNumber(max) && (max - min) / step <= 20) return ['slider', 'number']
  return ['number', 'input']
}

function stringControls(schema: SchemaObject, hint: FieldHint): string[] {
  const format = schema['format']
  if (isString(format) && FORMATS[format]) return FORMATS[format]
  const maxLength = schema['maxLength']
  if ((isNumber(maxLength) && maxLength > 200) || hint.multiline) return ['textarea']
  return ['input']
}

/** The control names for a schema that holds one value, best first. */
export function controlsFor(schema: SchemaObject, hint: FieldHint = {}): string[] {
  if (hint.control) return [hint.control]
  const options = optionsOf(schema)
  if (options) return choiceControls(options.length)
  const types = typesOf(schema)
  if (types.includes('array')) {
    const items = isObject(schema['items']) ? schema['items'] : {}
    return optionsOf(items) ? ['checkbox-group', 'toggle-group'] : ['input']
  }
  if (types.includes('boolean')) return ['switch', 'checkbox']
  if (types.includes('integer') || types.includes('number')) return numberControls(schema)
  return stringControls(schema, hint)
}

/** A warning in development builds only. */
export function devWarn(message: string): void {
  if (macroCondition(isDevelopingApp())) console.warn(message)
}

/** The first control name that is registered. With none, `input`, and a warning in development. */
export function pickControl(names: readonly string[]): string {
  const name = names.find(hasControl)
  if (name) return name
  devWarn(`Formwright: no control is registered for ${names.join(', ')}; the field uses "input"`)
  return 'input'
}

function isObjectSchema(schema: SchemaObject): boolean {
  return typesOf(schema).includes('object') || isObject(schema['properties'])
}

interface Walk {
  root: SchemaObject
  hints: FieldHints
}

/** The hint of a path: `x-formwright` of the schema, then `@hints`. */
function hintOf(walk: Walk, schema: SchemaObject, path: string): FieldHint {
  const own = isObject(schema['x-formwright']) ? (schema['x-formwright'] as FieldHint) : {}
  return { ...own, ...walk.hints[path] }
}

/** The label, hint and placeholder of a field. */
function textsOf(key: string, schema: SchemaObject, hint: FieldHint) {
  const description = isString(schema['description']) ? schema['description'] : undefined
  const help = hint.hint ?? description
  return {
    label: hint.label ?? (isString(schema['title']) ? schema['title'] : sentenceCase(key)),
    ...(help === undefined ? {} : { hint: help }),
    ...(hint.placeholder === undefined ? {} : { placeholder: hint.placeholder }),
  }
}

function describeProperty(
  walk: Walk,
  key: string,
  raw: unknown,
  path: string,
  required: boolean,
): FieldDescriptor | undefined {
  const schema = resolveSchema(walk.root, raw)
  const hint = hintOf(walk, schema, path)
  if (hint.hidden) return undefined
  const base = {
    key,
    path,
    schema,
    required,
    controls: [] as string[],
    ...textsOf(key, schema, hint),
  }
  const items = isObject(schema['items']) ? resolveSchema(walk.root, schema['items']) : undefined
  const custom = Boolean(hint.control)

  if (!custom && isObjectSchema(schema) && !optionsOf(schema)) {
    return { ...base, kind: 'object', fields: describe(walk, schema, path) }
  }
  if (!custom && typesOf(schema).includes('array') && items && isObjectSchema(items)) {
    return { ...base, kind: 'list', fields: describe(walk, items, path) }
  }
  const options = optionsOf(schema) ?? (items ? optionsOf(items) : undefined)
  return {
    ...base,
    kind: 'field',
    controls: controlsFor(schema, hint),
    ...(options ? { options } : {}),
  }
}

/** Fields with an order come first, lowest first. The others keep the schema order. */
function byOrder(
  a: { order: number | undefined; index: number },
  b: { order: number | undefined; index: number },
): number {
  if (a.order === undefined && b.order === undefined) return a.index - b.index
  if (a.order === undefined) return 1
  if (b.order === undefined) return -1
  return a.order - b.order || a.index - b.index
}

function describe(walk: Walk, container: SchemaObject, prefix: string): FieldDescriptor[] {
  const properties = isObject(container['properties']) ? container['properties'] : {}
  const required = new Set(isArray(container['required']) ? container['required'] : [])
  return Object.entries(properties)
    .map(([key, raw], index) => {
      const path = prefix ? `${prefix}.${key}` : key
      const field = describeProperty(walk, key, raw, path, required.has(key))
      return { field, index, order: field ? hintOf(walk, field.schema, path).order : undefined }
    })
    .filter((d): d is { field: FieldDescriptor; index: number; order: number | undefined } =>
      Boolean(d.field),
    )
    .sort(byOrder)
    .map(d => d.field)
}

/**
 * The fields of a JSON Schema, as a form renders them: one descriptor for each property, with
 * its label, its control names and its child fields. Local `$ref` and `allOf` resolve.
 */
export function fieldsOf(schema: object, options: FieldsOfOptions = {}): FieldDescriptor[] {
  const root = schema as SchemaObject
  return describe({ root, hints: options.hints ?? {} }, resolveSchema(root, root), '')
}
