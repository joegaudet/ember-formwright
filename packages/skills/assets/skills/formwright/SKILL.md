---
name: formwright
description: Build and test forms in an Ember app with Formwright (Form, f.Field, nested forms, f.List, SchemaForm, validators, adapters, custom controls) and its FormHarness test harnesses. Use when you add or change a form, a field, a control, a validator, an adapter, or a test of a form.
---

# Formwright

Formwright gives declarative, accessible forms to Ember. One `<Form>` and one `<f.Field>` give
the labels, ids, errors, `aria-invalid`, dirty state, reset and nested saves. Do not write
these by hand.

Guide: https://ember-workbench.dev/ember-formwright/guide/

## Install

```bash
npm install @ember-formwright/ember
npm install --save-dev @ember-formwright/test-support @harnessed-ts/should
```

Formwright works with Ember 6.12 LTS and 7.x, in Vite (Embroider) apps and classic apps.
For the optional theme, import `@ember-formwright/ember/theme.css`.

## A form

```gts
import { Form } from '@ember-formwright/ember'
import { z } from 'zod'

const userSchema = z.object({ email: z.string().email('That email looks off') })
const addressSchema = z.object({ city: z.string().min(1, 'City is required') })

<template>
  <Form @model={{@user}} @name="signup" @validator={{userSchema}} @onSubmit={{@save}} as |f|>
    <f.Field @for="email" @control="email" @label="Email" @hint="We never share it" />
    <f.Field @for="plan" @control="select" @label="Plan" @options={{@plans}} />

    <f.Form @model={{@user.address}} @name="address" @validator={{addressSchema}} as |a|>
      <a.Field @for="city" @label="City" />
    </f.Form>

    <f.Errors />
    <f.Submit>Sign up</f.Submit>
    <f.Reset />
  </Form>
</template>
```

- `@for` is the model path: `"email"`, `"address.city"`, `"items[0].name"`.
- `@validator` is a Standard Schema (zod, valibot, ArkType) or `(model) => ErrorMap`.
  Validation runs on submit. After a failed submit, it runs again on each change.
- `@onSubmit` saves the model. With no `@onSubmit`, the adapter saves it.
- Give each form a `@name`. The harnesses find the form by this name.
- The form yields `state`. `state.status` is a Real Enums value: `clean`, `dirty`, `invalid`
  or `submitting`. Ask `status.isSubmitting`. Do not compare the status to a string.
- Built-in controls: `input`, `email`, `password`, `search`, `tel`, `url`, `number`, `range`,
  `color`, `date`, `datetime`, `time`, `textarea`, `select`, `radio`, `checkbox`,
  `checkbox-group` and `currency`.

Pages: https://ember-workbench.dev/ember-formwright/guide/building-forms/forms.md,
https://ember-workbench.dev/ember-formwright/guide/building-forms/fields.md,
https://ember-workbench.dev/ember-formwright/guide/building-forms/validation.md,
https://ember-workbench.dev/ember-formwright/guide/building-forms/nested-forms.md.

## Lists

Use `f.List @for="lines"` for an array of objects. It yields `l.Item` (an item form with
`index`), `item.Remove`, `item.MoveUp`, `item.MoveDown`, `l.Add` (with `@add`), `l.Empty` and
`l.Errors`. Each change sets a new array on the model. See
https://ember-workbench.dev/ember-formwright/guide/building-forms/lists.md.

## A form from a JSON Schema

`<SchemaForm @schema @model>` from `@ember-formwright/json-schema` renders a field for each
property, with the schema as the validator. `<SchemaFields @form={{f}} @schema>` renders only
the fields, in a form that your app owns. `jsonSchema(schema)` gives the validator alone. See
https://ember-workbench.dev/ember-formwright/guide/schema-forms/overview.md.

## Custom controls and adapters

A custom control is a component with `ControlSignature<Value, Args>`. Put `@id` on the focusable
element, and call `@onChange(value)`. Register it with `registerControl('stepper', Stepper)`,
and declare the name in `FormwrightControls`. See
https://ember-workbench.dev/ember-formwright/guide/controls/custom-controls.md.

Before you write a control, look for an add-on package: `@ember-formwright/power-select`,
`@ember-formwright/power-calendar`, `@ember-formwright/maskito`, `@ember-formwright/file-upload`,
`@ember-formwright/tiptap` and `@ember-formwright/layouts`.

An adapter reads, writes, saves and rolls back the model. Use `@ember-formwright/warp-drive`,
`@ember-formwright/changeset` or `@ember-formwright/millwork`, or set your own with `@adapter`
or `setDefaultAdapter()`. For Real Enums values as options, use `@ember-formwright/real-enums`.
See https://ember-workbench.dev/ember-formwright/guide/going-further/data-layers.md.

## Tests

Describe each form one time as a `FormHarness` subclass. Import `@harnessed-ts/should/register`
one time in `tests/test-helper.ts`.

```ts
import {
  FormHarness,
  InputHarness,
  SelectHarness,
  field,
  form,
  list,
  type ListHarness,
} from '@ember-formwright/test-support'

class AddressForm extends FormHarness {
  @field(InputHarness) declare city: InputHarness
}

class LineForm extends FormHarness {
  @field(InputHarness) declare sku: InputHarness
}

class SignupForm extends FormHarness {
  static formName = 'signup'

  @field(InputHarness) declare email: InputHarness
  @field(SelectHarness) declare plan: SelectHarness
  @form(AddressForm) declare address: AddressForm
  @list(LineForm) declare lines: ListHarness<LineForm>
}

const signup = new SignupForm()
await signup.email.fillIn('ada@example.com')
await signup.plan.select('team')
await signup.address.city.fillIn('Lisbon')
await signup.lines.add()
await signup.submit()

await signup.email.read('errors').should.eql([])
await signup.read('status').should.equal('clean')
```

- Await each `should`. `read(name)` reads a getter as a promise, so it has `should`.
- The field harnesses are `InputHarness`, `NumberHarness`, `CurrencyHarness`, `SelectHarness`,
  `RadioHarness`, `CheckboxHarness` and `CheckboxGroupHarness`. For a custom control, subclass
  `FieldHarness`.
- For `<SchemaForm>`, use `SchemaFormHarness`. It finds a field by its full path
  (`address.city`).
- Do not query the `data-test-fw-*` selectors in a test. Use the harness.

Page: https://ember-workbench.dev/ember-formwright/guide/going-further/testing.md.

## Workbench rules

- **Tests:** a component, integration or acceptance test uses a Harnessed harness and the
  `@harnessed-ts/should` matchers. Plain logic with no UI can use the assertions of the test
  runner.
- **UI around the form:** a demo, a story or an app screen uses the components of Joinery
  (`@ember-joinery/ember`), not a raw `<button>`, `<input>`, `<select>` or `<table>`. For
  Joinery controls inside a Formwright form, use `@ember-joinery/formwright`.
- **Closed sets:** a closed set of string values in Ember code (a plan, a role, a status) is a
  Real Enums class from `@real-enums/core`, not a string union.
