import { get, set } from '@ember/object'
import { isArray, isPlainObject } from '@sindresorhus/is'
import type { FieldDescriptor } from './fields.ts'

/** A new value from the `default` of each field. An object gets its own defaults; a list is empty. */
export function defaultsOf(fields: readonly FieldDescriptor[]): Record<string, unknown> {
  const model: Record<string, unknown> = {}
  for (const field of fields) {
    const value = field.schema['default']
    if (field.kind === 'object')
      model[field.key] = isPlainObject(value) ? { ...value } : defaultsOf(field.fields ?? [])
    else if (field.kind === 'list') model[field.key] = isArray(value) ? [...value] : []
    else if (value !== undefined) model[field.key] = isArray(value) ? [...value] : value
  }
  return model
}

/**
 * Gives a model the objects and lists that its schema has and it does not, so that nested forms
 * and lists have a value to edit. It does not change a value that is there.
 */
export function fillContainers(model: object, fields: readonly FieldDescriptor[]): void {
  for (const field of fields) {
    if (field.kind === 'field') continue
    let value: unknown = get(model, field.key)
    if (value === undefined || value === null) {
      value = field.kind === 'object' ? defaultsOf(field.fields ?? []) : []
      set(model as Record<string, unknown>, field.key, value)
    }
    if (field.kind === 'object' && isPlainObject(value)) fillContainers(value, field.fields ?? [])
  }
}
