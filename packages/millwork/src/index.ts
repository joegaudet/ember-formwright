import { get, notifyPropertyChange, set } from '@ember/object'
import { pojoAdapter, type ModelAdapter } from '@ember-formwright/ember'
import { definitionOf, type Shape, type StructuredClass, type Value } from '@millwork-ts/core'

function isValue(node: unknown): node is Value {
  return (node as { constructor?: { kind?: unknown } } | null)?.constructor?.kind === 'value'
}

/** A copy of `value` with the field at `path` changed. Nested values are copied too. */
function withPath(value: Value, [name, ...rest]: string[], next: unknown): Value {
  const field = rest.length === 0 ? next : withPath(get(value, name!) as Value, rest, next)
  return value.with({ [name!]: field } as Partial<Omit<Value, keyof Value>>)
}

/**
 * Lets Formwright forms edit Millwork shapes:
 *
 * - fields read and write dotted paths through nested shapes and shape arrays
 *   (`shipTo.city`, `items.0.sku`)
 * - a write inside a value replaces the value with `value.with()` at the nearest shape field
 * - reset calls `shape.rollback()`; a nested form over a nested shape rolls back only its path
 * - nested forms save their shape when `shape.isDirty`
 *
 * Use it per form (`<Form @adapter={{millworkAdapter}}>`) or for every form:
 * `setDefaultAdapter(millworkAdapter)` in your app.ts.
 */
export const millworkAdapter: ModelAdapter<Shape> = {
  get: pojoAdapter.get,
  set(model, path, next) {
    const names = path.split('.')
    let owner: object = model
    for (let i = 0; i < names.length - 1; i++) {
      const node = get(owner, names[i]!) as unknown
      if (isValue(node)) return void set(owner, names[i]!, withPath(node, names.slice(i + 1), next))
      owner = node as object
    }
    set(owner, names.at(-1)!, next)
  },
  save: pojoAdapter.save,
  rollback(model) {
    model.rollback()
    // The shape keeps its raw value outside Ember's tracking: tell readers each field changed.
    for (const { name } of definitionOf(model.constructor as StructuredClass).fields) {
      notifyPropertyChange(model, name)
    }
  },
  needsSave: model => model.isDirty,
}
