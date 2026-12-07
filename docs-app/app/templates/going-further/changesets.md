# Changesets

With [ember-changeset](https://github.com/adopted-ember-addons/ember-changeset), a form edits a
changeset instead of the model. Edits stay in the changeset until a valid submit applies
and saves them. Reset drops them, and the model never gets a half-made edit.

<Example @name="data-changeset" @title="Editing through a changeset" @noModel={{true}} />

## What forms already do, without a changeset

Possibly, you do not need one. With a plain object or a `@tracked` class, a `<Form>` and its
fields already track changes and undo them:

- **A baseline per field.** When a field first renders, its form records the value it shows.
  After a successful submit, the saved values become the new baseline.
- **One status.** `f.state.status` is `clean`, `dirty`, `invalid` or `submitting` (ask it
  `status.isDirty`). `data-status` on the `<form>` shows the same status. See
  [States](../building-forms/forms.md#states).
- **Dirty state.** `f.state.isDirty` (and `data-dirty` on the form) is true while any field
  differs from its baseline. If you type the old value back, the field is clean again. Nested
  forms count toward their parent.
- **Reset.** `<f.Reset>` writes each changed value back to the model with Ember's `set`. It also
  clears the errors, drops any unconfirmed drafts and resets nested forms.
- **Rollback on teardown.** When the user leaves a page with unsaved changes, the form rolls them
  back. So a half-edited model never stays behind. `@resetOnDestroy={{false}}` keeps them.
- **Drafts before the model.** With [`@requireConfirm`](../building-forms/forms.md) or
  `@inline`, a field holds a change as a draft until ✓ or Enter. ✕ or Esc drops the draft, and
  the model never gets it.
- **Nested saves.** Submit saves the root model first. Then it saves each nested form that has
  changes, parents before children.

### When to use a changeset

- **Other UI must not see unsaved edits.** Without a changeset, a field writes to the model as you
  type (or as you commit a draft). So any other UI that shows that model updates too. A changeset
  holds every edit until it saves.
- **Rollback beyond the fields.** Native rollback restores only the paths that the form's fields
  bound. It keeps objects by reference. `changeset.rollback()` drops every pending change.
- **A failed save.** With a changeset, the model goes back to how it was. The edits stay buffered
  for a retry. Without a changeset, the model already holds the edits.
- **Validations you already have**, written for `ember-changeset-validations`.

[Rolling back](../going-further/data-layers.md#rolling-back) compares the two in detail. The
animation below shows both.

## Setup

1. **Install** the adapter next to ember-changeset:

   ```bash
   npm install @ember-formwright/changeset ember-changeset
   ```

2. **Describe the validations as a map**, one validator per field. Each returns `true`, or
   the message. `ember-changeset-validations` validators work here too.

   ```ts
   export const UserValidations = {
     email: (_key: string, value: unknown) => String(value).includes('@') || 'Enter an email',
   }
   ```

3. **Pass the changeset as the model**, with the adapter and the validator:

   ```hbs
   <Form
     @model={{changeset @user UserValidations}}
     @adapter={{changesetAdapter}}
     @validator={{changesetValidator}}
     as |f|
   >
     <f.Field @for='email' @label='Email' />
     <f.Submit />
     <f.Reset />
   </Form>
   ```

   In TypeScript, `Changeset(user, lookupValidator(UserValidations), UserValidations)` builds
   the same changeset.

## What the form does

| The form does      | The changeset gets                                                       |
| ------------------ | ------------------------------------------------------------------------ |
| read / write       | through the changeset, never the model                                   |
| validate           | `changeset.validate()`, with `@validator={{changesetValidator}}`         |
| submit             | `changeset.save()`: applies the changes, then calls the model's `save()` |
| reset              | `changeset.rollback()`                                                   |
| save a nested form | when its own changeset `isDirty`                                         |

## One state machine, three data layers

Every form runs the same [Switchyard](https://ember-workbench.dev/switchyard/)
[state machine](../building-forms/forms.md#states): `clean`, `dirty`, `invalid` and
`submitting`, read as `f.state.status`. The data layer never changes the states. It changes only
where pending changes live and who rolls them back.

In a form, every change writes through the adapter immediately. Inline, the field keeps a draft
until you commit it with ✓ or Enter. ✕ or Esc drops the draft. Submit saves the pending changes,
and Reset rolls them back.

Each data layer keeps the pending changes in a different place:

- **WarpDrive:** the record tracks its own dirty attributes. So any other UI that shows the
  record shows an edit immediately. Reset calls `rollbackAttributes()`.
- **ember-changeset:** the changeset holds the edits. The model gets nothing until the changeset
  saves. Reset calls `changeset.rollback()`.
- **Default:** with a plain object or `@tracked` class, edits go directly to the model.
  Formwright keeps a baseline: the values that the fields had when they rendered or last saved.
  Reset writes the baseline back, and a successful submit records a new one.

Pick a mode and a data layer. Then press **Play**, or step through.

<CommitFlow />

| What you do         | Form                           | Inline                                       |
| ------------------- | ------------------------------ | -------------------------------------------- |
| Change a value      | writes through the adapter     | stays as the field's draft                   |
| Commit (✓ or Enter) | (no draft)                     | the adapter writes the draft                 |
| Cancel (✕ or Esc)   | (no draft)                     | the field drops the draft and writes nothing |
| Submit              | saves the pending changes      | saves the pending changes (or `@autoSubmit`) |
| Reset               | rolls the pending changes back | rolls committed changes back                 |

## Validation

Use `changesetValidator` whenever the changeset has validations. It stops an invalid submit
and shows each message on its field. Without it, an invalid changeset's own `save()` skips the
changes but still saves the model. So `changesetAdapter` refuses to save an invalid changeset.

Build the changeset with a validation map, as in step 2. A changeset that you build from a single
validator function checks only the fields that changed. So an empty field that nobody touched
passes.

## Saving

`changeset.save()` applies the changes, then calls the model's `save()`. The model can be a
WarpDrive record. If its `save()` fails (for example with a 422), the adapter puts the model's
values back. The edits stay in the changeset, ready for a retry or a reset.

## Rolling back

Reset calls `changeset.rollback()`, which drops the pending changes and their validation errors.
Nothing that reads the model sees the edit, before or after. So a changeset is the right choice
when an edit must stay private until it saves. An example is a modal over a list that shows the
same record.

Without a changeset, Formwright rolls back natively. It writes back the values that the form's
fields had when they rendered or last saved.
[Rolling back](../going-further/data-layers.md#rolling-back) compares the two in full.

## Nested forms

A nested form's `@model` is one of two things. It is its own changeset, which saves with the
root when it is dirty. Or it is part of the parent's (`@model={{@model.address}}`). Edits to a
part go into the parent changeset. That changeset saves them and rolls them back with everything
else. For a nested object outside the changeset, give that form its own `@adapter`.
