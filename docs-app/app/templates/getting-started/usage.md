# Usage

A form owns a model, saves it on submit, and can reset it to the values it last saved.

<Example @name="submit-and-reset" @title="Save and discard" />

## The model

`@model` can be any object:

- **A class with `@tracked` fields**, as in these examples. Changes re-render everything that
  reads them.
- **A plain object.** Formwright reads and writes it through Ember's `get` and `set`, so plain
  objects stay reactive too.
- **A WarpDrive / ember-data record**, with `@ember-formwright/warp-drive`. Submit calls
  `record.save()`, and reset calls `rollbackAttributes()`. See [Data layers](../going-further/data-layers.md).
- **An ember-changeset changeset**, with `@ember-formwright/changeset`. Edits stay in the
  changeset until a valid submit applies and saves them. Reset calls `changeset.rollback()`.
  See [Changesets](../going-further/changesets.md).
- **A Millwork shape**, with `@ember-formwright/millwork`. Fields edit nested paths such as
  `items.0.sku`, and reset calls `shape.rollback()`. See [Millwork](../going-further/millwork.md).

## Submitting

A submit validates the form (see [Validation](../building-forms/validation.md)). Then the form
saves:

- With `@onSubmit`, Formwright calls it with the model and awaits what it returns.
- Without it, the adapter saves: `model.save()` if the model has one.

Enter in a text field submits the form (when the form has a `<f.Submit>`). A click on
`<f.Submit>` also submits it. While the save is pending, `f.state.isSubmitting` is true and the
submit button is `aria-busy`. A second submit joins the save in progress, so the form does not
save twice.

## Resetting

`<f.Reset>` (or `f.state.reset()`) puts every field back to the value it had when the form
rendered or last saved. If the adapter can roll back, the adapter does the reset instead.
WarpDrive calls `rollbackAttributes()`, and a changeset drops its pending changes. See
[Rolling back](../going-further/data-layers.md#rolling-back) for how they differ.

A form also resets unsaved changes on teardown. So when the user leaves a page, no half-edited
model stays behind. Pass `@resetOnDestroy={{false}}` to keep the changes.

## What a form yields

| Yielded               |                                                                                                                                                                                    |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `f.Field`             | A field bound to this form.                                                                                                                                                        |
| `f.Form`              | A nested form. See [Nested forms](../building-forms/nested-forms.md).                                                                                                              |
| `f.Submit`, `f.Reset` | Buttons. Pass your own text as the block.                                                                                                                                          |
| `f.Button`            | A plain button that shows a busy state while the promise from `@onClick` is pending.                                                                                               |
| `f.Errors`            | Form-level errors, plus any error that no field shows.                                                                                                                             |
| `f.state`             | `status` (ask it `status.isDirty`), `isDirty`, `isSubmitting`, `isValid`, `errors`, `model`, `submit()`, `reset()`, `validate()`. See [States](../building-forms/forms.md#states). |
