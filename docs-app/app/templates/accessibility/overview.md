# Accessibility

Formwright connects the parts of a field that assistive technology reads. These parts are the
label, the hint, the errors and the invalid state. You give each field a label. Formwright does
the rest.

## What every field gets

| Part        | What Formwright renders                                                                                         |
| ----------- | --------------------------------------------------------------------------------------------------------------- |
| Label       | `<label for>` that points at the control. A required field's `*` is `aria-hidden`; the control has `required`.  |
| Hint        | A paragraph with its own id. The control's `aria-describedby` points at it.                                     |
| Errors      | A region with `aria-live="polite"`. It is always in the page, so it announces errors as they appear.            |
| Invalid     | While a field has errors, its control has `aria-invalid="true"` and `aria-describedby` adds the errors' id.     |
| Groups      | `radio` and `checkbox-group` render a `<fieldset>`, named by a `<legend>`. The fieldset has `aria-describedby`. |
| Inline edit | Before an edit starts, the value is a `<button>` with `aria-expanded`.                                          |

The add-on controls are power-select, date picker, phone, file upload and rich text. Each one
passes `aria-invalid` and `aria-describedby` to its own focusable element in the same way.

## A failed submit

When a submit fails validation, focus moves to the first control with `aria-invalid="true"`.
Each field's error region announces its message. Send this form empty:

<Example @name="accessibility" @title="Focus and announced errors" />

## Built-in strings

The ✓ and ✕ of a confirmed field are icon buttons. Their accessible names are "Apply" and
"Cancel". You set the names with `@applyLabel` and `@cancelLabel`. Like every other built-in
string, the names go through your translator. See
[Translation](../internationalization/translation.md).

A textarea with `@showCount` shows its character count in an `aria-live="polite"` region.

## What your app owns

- **A label for every field.** Without `@label`, Formwright renders no label. Give the control a
  name some other way, or the axe audit fails.
- **Custom controls.** A [custom control](../controls/custom-controls.md) receives `@id`,
  `@invalid` and `@describedBy`. Put them on its focusable element as `id`, `aria-invalid` and
  `aria-describedby`. On a failed submit, focus finds the control by `aria-invalid`.
- **Contrast.** Every example in this guide passes axe, colour contrast included, with the
  theme loaded. If you [re-theme](../going-further/theming.md),
  check your own.

<div class="callout">

A `checkbox-group` does not mark its checkboxes `aria-invalid`, so a failed submit does not move
focus to it. Its error region still announces its errors.

</div>

## Joinery

[Joinery](https://ember-workbench.dev/ember-joinery/) renders Formwright fields with its own
components through `@ember-joinery/formwright`. Those controls follow
[Joinery's accessibility](https://ember-workbench.dev/ember-joinery/guide/accessibility/index.md).

## Testing

End every form test with an axe audit. See [Accessibility testing](testing.md).
