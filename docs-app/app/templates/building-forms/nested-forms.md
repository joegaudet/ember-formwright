# Nested forms

A form can contain forms for related models: a product and its warehouse, an order and its
address. Use `f.Form`. It renders a `<fieldset>` (forms cannot nest in HTML), with `@legend` as
its legend.

<Example @name="nested-forms" @title="A product and its warehouse" />

A nested form infers its own model from `@model`. So the [types](./fields.md) of its fields,
values and errors come from that model. In the example above, Glint checks
`w.Field @for="city"` against `Warehouse`. A `w.Field @for="sku"` gives a type error. The
warehouse's validator returns an `ErrorMap<Warehouse>`.

## How they behave

- **One submit.** When you submit the root form, Formwright validates every nested form. If one
  is invalid, nothing saves.
- **Parents save first.** The root saves its model. Then each nested form that needs a save
  saves, level by level. When a child saves, its parent already has an id.
- **Only what changed.** A nested form saves when one of its fields changed. With
  `@ember-formwright/warp-drive`, it also saves when its record is new or deleted.
- **Shared settings.** `@disabled`, `@readonly`, `@inline`, `@requireConfirm` and `@adapter`
  pass down. A nested form can override them.
- **Own hooks.** A nested form's `@didSubmit` and `@failedSubmit` run for its own save.
- **Own tests.** In a harness, declare the nested form with `@form(ChildHarness)`. See
  [Testing](../going-further/testing.md).

<div class="callout">

**Coming from ember-foxy-forms**

Instead of `<FormFor @parentForm={{f.self}}>`, use `<f.Form>`. `@didSubmit` and `@failedSubmit`
on the child replace `@childDidSubmit` and `@childFailedSubmit` on the parent.

</div>
