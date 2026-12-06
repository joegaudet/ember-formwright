# Fields

A field binds one model path to one control. The field renders each part: the label, an optional
hint, the control and its errors. Formwright connects each part for assistive technology.

<Example @name="field-anatomy" @title="Label, hint, placeholder, required, format" />

## Arguments

| Argument                                              |                                                                                                                                    |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `@for`                                                | The model path: `"email"`, `"address.city"`, `"items[0].name"`.                                                                    |
| `@label`                                              | The field's `<label>`, or `<legend>` for group controls (radio, checkbox group).                                                   |
| `@hint`                                               | Help text under the label. The control's `aria-describedby` points at it.                                                          |
| `@placeholder`                                        | The control gets it. In inline mode, the field shows it when there is no value.                                                    |
| `@required`                                           | Marks the control `required` and shows `*`. Validation is still the validator's job.                                               |
| `@control`                                            | A control name (`"email"`) or a component that fits the path. Default `"input"`. See [Controls](../controls/built-in-controls.md). |
| `@options`, `@optionKey`, `@optionLabel`, `@storeKey` | Options for select, radio and checkbox group.                                                                                      |
| `@min`, `@max`, `@step`                               | Bounds for number, range and date controls; `@max` also caps a checkbox group.                                                     |
| `@maxLength`, `@showCount`                            | Length cap and counter for text controls.                                                                                          |
| `@currency`, `@locale`                                | For the currency control.                                                                                                          |
| `@disabled`, `@readonly`, `@requireConfirm`           | Override the form's setting for this field.                                                                                        |
| `@format`                                             | Formats the value shown in inline mode.                                                                                            |
| `@applyLabel`, `@cancelLabel`                         | The accessible names of ✓ and ✕. See [Translation](../internationalization/translation.md).                                        |

## Typed paths and values

In a `.gts` template that Glint checks, the form's `@model` types each field. `@for` must be one
of the model's paths. So a typo, a nested key that does not exist or a method name fails
`ember-tsc`. The path then types the values that the field gives: its block's `value` and the
value that `@format` receives.

<!-- prettier-ignore -->
```handlebars
<Form @model={{this.account}} as |f|>
  <f.Field @for="email" />                        {{! ok }}
  <f.Field @for="address.city" />                 {{! ok }}
  <f.Field @for="items.0.name" />                 {{! ok, so is items[0].name }}
  <f.Field @for="emial" />                        {{! type error }}
  <f.Field @for="seats" @format={{formatSeats}} /> {{! formatSeats gets a number }}
  <f.Field @for="name" as |field|>
    {{field.value}}                               {{! a string }}
  </f.Field>
</Form>
```

The same types reach the rest of the form. `f.state.model` is the model. `f.state.errors` and
`@didNotSubmit` get an `ErrorMap<Model>`, keyed by the model's paths.
`@onChange(path, value, model)` types `value` by `path`. Formwright exports two types for your
code: `Path<Model>`, the union of paths, and `PathValue<Model, Path>`, the type at a path.

Paths go five levels deep. They stop at `Date`, `Map`, `Set` and other built-ins. A loosely
typed model accepts any string as a path and gives `unknown` values. Such a model has the type
`any` or `object`, or a type with an index signature such as `Record<string, unknown>`.
Loose-mode `.hbs` templates do the same. A nested form over one of those `unknown` values, like a
changeset's `cs.address`, is loose too.

## Typed controls

The control must fit the path too. The path must hold any value that the control stores. The
control must show any value that the path holds. A field then takes only the arguments that its
control takes, typed for that path.

<!-- prettier-ignore -->
```handlebars
<Form @model={{this.account}} as |f|>
  <f.Field @for="seats" @control="number" @min={{1}} /> {{! ok: seats is number | null }}
  <f.Field @for="seats" />                              {{! type error: a text input stores strings }}
  <f.Field @for="terms" @control="text" />              {{! type error: terms is a boolean }}
  <f.Field @for="email" @currency="EUR" />              {{! type error: only currency takes it }}
  <f.Field @for="plan" @control="select" @options={{PLANS}} /> {{! the options must be plans }}
</Form>
```

A field without `@control` is a text input. So a path that is not a string needs one. `number`
and `currency` store `null` when their input is empty. `select` does the same when the user
picks its blank option. So their paths must allow `null` (`seats: number | null`). With
`@storeKey`, the options can be anything: the field stores their keys. Loose paths take any
control.

## What a field renders

```html
<div class="fw-field fw-field--email" data-test-fw-field="email" data-invalid data-required>
  <label class="fw-label" for="fw-12">Email<span class="fw-required">*</span></label>
  <p class="fw-hint" id="fw-12-hint">We never share it.</p>
  <div class="fw-control-area">
    <input
      id="fw-12"
      type="email"
      aria-invalid="true"
      aria-describedby="fw-12-hint fw-12-errors"
      required
    />
  </div>
  <div class="fw-errors" id="fw-12-errors" aria-live="polite">
    <ul>
      <li class="fw-error">That email looks off</li>
    </ul>
  </div>
</div>
```

The `data-*` states (`data-dirty`, `data-invalid`, `data-disabled`, `data-required`) are for
styling. The `data-test-fw-*` attributes are for tests.

## Your own layout: the block form

Give a field a block, and the field yields a `Control`. That control already uses the field's
id, value and errors. Pass it control-specific arguments, or wrap it in your own markup. The
label, hint and errors still render around it.

<Example @name="field-layout" @title="Wrapping the control" />

The block also yields `id`, `value`, `errors` and `isInvalid`, so your markup can follow the
field's state.

The block replaces only the control. To move the label, hint or errors, use a
[layout](./layouts.md).

<div class="callout">

**Coming from ember-foxy-forms**

`@using` is now `@control`, `@infoText` is `@hint`, and `@formatValue` is `@format`.
`@format` or the block form replaces `@displayValueComponent`. `@valueTooltip` and `@editText`
are gone. Put that text in your own markup, or in `@hint`. Composite fields (an array `@for`
with `@withMapping`) are now a control bound to an object. See
[Custom controls](../controls/custom-controls.md).

</div>
