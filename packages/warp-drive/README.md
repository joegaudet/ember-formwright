# @ember-formwright/warp-drive

Lets Formwright forms edit WarpDrive and ember-data records.

```bash
npm install @ember-formwright/ember @ember-formwright/warp-drive
```

```ts
// app/app.ts: every form
import { setDefaultAdapter } from '@ember-formwright/ember'
import { warpDriveAdapter } from '@ember-formwright/warp-drive'

setDefaultAdapter(warpDriveAdapter)
```

or one form: `<Form @model={{@post}} @adapter={{warpDriveAdapter}}>`.

| Form action       | Record                                                                |
| ----------------- | --------------------------------------------------------------------- |
| Submit            | `record.save({ adapterOptions: { idempotencyKey } })`                 |
| Reset             | `record.rollbackAttributes()`                                         |
| Field errors      | `record.errors.errorsFor(path)`; `base` errors show in `<f.Errors />` |
| Nested `<f.Form>` | Saved with the root when `hasDirtyAttributes`, `isNew` or `isDeleted` |

The adapter only reads those members, so any record-like object that has them works.

## Idempotent saves

The key of the form goes to the save as `adapterOptions.idempotencyKey`. Send it as the
`Idempotency-Key` header, so a retry after a lost response does not save the record two times.

- A legacy adapter: `class ApplicationAdapter extends idempotentAdapter(JSONAPIAdapter) {}`.
- The request builders: set the header in `@onSubmit`, and put `idempotencyHandler` in the
  handlers of the store.

Both retry a 409 `in-progress` after `Retry-After`, 3 times at most. Both throw each problem of
the protocol as an `IdempotencyError`. See
[Idempotent saves](https://ember-workbench.dev/formwright/guide/going-further/data-layers.md#idempotent-saves).
