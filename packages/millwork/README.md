# @ember-formwright/millwork

Lets Formwright forms edit [Millwork](https://ember-workbench.dev/millwork/) shapes.

```bash
npm install @ember-formwright/ember @ember-formwright/millwork @millwork-ts/core
```

```ts
// app/app.ts: every form
import { setDefaultAdapter } from '@ember-formwright/ember'
import { millworkAdapter } from '@ember-formwright/millwork'

setDefaultAdapter(millworkAdapter)
```

or one form: `<Form @model={{@order}} @adapter={{millworkAdapter}}>`.

| Form action       | Shape                                                                     |
| ----------------- | ------------------------------------------------------------------------- |
| Read and write    | Dotted paths through nested shapes and shape arrays: `items.0.sku`        |
| Write in a value  | `value.with({...})`, set on the nearest shape field                       |
| Submit            | `@onSubmit`, or `model.save()` if the model has one                       |
| Reset             | `shape.rollback()`; a nested form over a nested shape rolls back its path |
| Nested `<f.Form>` | Saved with the root when `shape.isDirty`                                  |

Validators that `millwork-codegen` makes are Standard Schemas: pass `validators.Address` to
`@validator`. See the [guide](https://ember-workbench.dev/formwright/guide/going-further/millwork).
