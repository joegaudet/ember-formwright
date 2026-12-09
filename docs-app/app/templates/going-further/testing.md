# Testing

`@ember-formwright/test-support` drives forms the way a user does, through selectors that every
Formwright form renders. Describe each form once as a harness class. Then use it in any test.
Every example in this guide has a **Test** tab with the test that covers it. For axe audits and
ARIA assertions, see [Accessibility testing](../accessibility/testing.md).

```bash
npm install --save-dev @ember-formwright/test-support @harnessed-ts/should
```

The harnesses are [Harnessed](https://ember-workbench.dev/harnessed/) component harnesses. Import
`should` once, in `tests/test-helper.ts`:

```ts
import '@harnessed-ts/should/register'
```

At this time, `@harnessed-ts/should` does not report to QUnit. An assertion throws when it
fails, and QUnit does not count it. So a test with only `should` assertions can fail as a test
with no assertions. To prevent this, add this temporary hook in `start()`:

```ts
QUnit.hooks.afterEach(function (assert) {
  if (QUnit.config.current.assertions.length === 0) assert.expect(0)
})
```

## A form is a class

```ts
import {
  FormHarness,
  InputHarness,
  SelectHarness,
  CheckboxHarness,
  field,
  form,
} from '@ember-formwright/test-support'

export class AddressForm extends FormHarness {
  @field(InputHarness) declare city: InputHarness
}

export class SignupForm extends FormHarness {
  static formName = 'signup' // <Form @name="signup">; omit for the first form on the page

  @field(InputHarness) declare email: InputHarness
  @field(SelectHarness, 'plan.id') declare plan: SelectHarness // the path defaults to the property name
  @field(CheckboxHarness) declare terms: CheckboxHarness
  @form(AddressForm) declare address: AddressForm // <f.Form @name="address">
}
```

```ts
test('signing up', async function () {
  await render(<template><Signup /></template>)
  const signup = new SignupForm()

  await signup.email.fillIn('ada@example.com')
  await signup.plan.select('team')
  await signup.address.city.fillIn('Lisbon')
  await signup.submit()

  await signup.terms.read('errors').should.eql(['Please accept the terms'])
  await signup.terms.read('isInvalid').should.be.true()
})
```

## Assertions

Await every `should` assertion. Three forms cover a form test:

- **A getter**: `read(name)` reads it as a promise, so it gets a `should`:
  `await signup.email.read('value').should.equal('ada@example.com')`.
- **A method**: each method that returns a promise has a `should`:
  `await owner.options().should.eql(['Ada', 'Grace'])`. `read(name, ...args)` also calls a
  method that does not return a promise: `await body.read('isActive', 'bold').should.be.true()`.
- **The element**: `await signup.should.not.be.absent()` and
  `await signup.email.should.be.absent()` assert on the form or field element.

The terms are those of [`@harnessed-ts/should`](https://ember-workbench.dev/harnessed/guide/):
`equal`, `eql`, `include`, `match`, `null()`, `true()`, `false()`, with `not`.
An assertion can call its method again. So do not assert on an action such as `submit`.

A harness creates each child harness once, the first time you read it, and keeps it.
`signup.email` is the same object for the life of `signup`. Only the DOM lookup behind it runs
on every read, so a harness still works after a re-render.

With Ember's legacy decorators, write `declare` (TypeScript) or a bare field (JavaScript). With
standard decorators, write `accessor`.

## Field harnesses

| Class                  | For                                      | Adds                                                                                                                                                                                                                                                                   |
| ---------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `FieldHarness`         | any field                                | `label`, `hint`, `errors`, `isInvalid`, `isDirty`, `isRequired`, `isDisabled`, `isFocused`, `hasLegend`, `descriptions`, `characterCount`, `control`, `displayText`, `controlAttribute(name)`, `isOptionDisabled(key)`, `edit()`, `commit()`, `cancel()`, `read(name)` |
| `InputHarness`         | text-like controls, `textarea`, `masked` | `fillIn(text)`, `value`                                                                                                                                                                                                                                                |
| `NumberHarness`        | `number`, `range`                        | `fillIn(n)`, `value`                                                                                                                                                                                                                                                   |
| `CurrencyHarness`      | `currency`                               | `fillIn(text)` (then blurs), `value` (as shown)                                                                                                                                                                                                                        |
| `SelectHarness`        | `select`                                 | `select(key)`, `value`, `options`                                                                                                                                                                                                                                      |
| `RadioHarness`         | `radio`                                  | `select(key)`, `value`, `options`                                                                                                                                                                                                                                      |
| `CheckboxHarness`      | `checkbox`                               | `check()`, `uncheck()`, `toggle()`, `value`                                                                                                                                                                                                                            |
| `CheckboxGroupHarness` | `checkbox-group`                         | `select(keys)`, `toggle(key)`, `value`                                                                                                                                                                                                                                 |

If you point a harness at the wrong control, it fails with a message that says so.

The add-on controls ship their own harnesses. Each one extends `FieldHarness`:

| Harness              | From                                            | For                                                                            |
| -------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------ |
| `PowerSelectHarness` | `@ember-formwright/power-select/test-support`   | [`power-select`, `power-select-multiple`](../controls/power-select.md#testing) |
| `DatePickerHarness`  | `@ember-formwright/power-calendar/test-support` | [`date-picker`, `date-range`](../controls/date-picker.md#testing)              |
| `PhoneHarness`       | `@ember-formwright/maskito/test-support`        | [`phone`](../controls/phone.md#testing)                                        |
| `FileUploadHarness`  | `@ember-formwright/file-upload/test-support`    | [`file`, `files`](../controls/file-upload.md#testing)                          |
| `RichTextHarness`    | `@ember-formwright/tiptap/test-support`         | [`rich-text`](../controls/rich-text.md#testing)                                |

A `FormHarness` has `submit()`, `reset()`, `errors` (form-level), `status`, `isDirty` and
`isSubmitting`, `read(name)`, and `field(path, Class)` / `form(name, Class)` for one-off lookups.

A form or field harness extends `ComponentHarness` from `@harnessed-ts/core`. It finds its
element through the selectors below, so it addresses one form or one field. `nth(0)` is the
harness itself, and other indexes throw. Harnessed element decorators such as `@ByRole` do not
work inside a form harness.

## Custom controls

Subclass `FieldHarness` with getters and actions that match how a user operates the control.
A getter of your own gets a `should` through `read(name)` too.
The [custom controls](../controls/custom-controls.md) page has a rating control and its
harness.

## Selectors

The harnesses use these selectors. You can use them too.

| Selector                                                                  | On                                                                  |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `data-test-fw-form="<name>"`                                              | The `<form>`, or a nested form's `<fieldset>`                       |
| `data-test-fw-field="<path>"`                                             | A field by model path; `items[0].name` normalizes to `items.0.name` |
| `data-test-fw-path="<root.path>"`                                         | The same field, from the root form                                  |
| `data-test-fw-type="<control>"`                                           | The field's control name                                            |
| `data-test-fw-label`, `-hint`, `-error`, `-display`, `-commit`, `-cancel` | Parts of a field                                                    |
| `data-test-fw-option="<key>"`                                             | An option of a select, radio or checkbox group                      |
| `data-test-fw-submit`, `-reset`, `-button`                                | Buttons                                                             |

For harnesses beyond forms, see [harnessed](https://ember-workbench.dev/harnessed/). It runs one
harness class under Playwright, Cypress and jsdom as well as Ember.

<div class="callout">

**Coming from ember-foxy-forms**

The selectors above replace `data-test-form-for`, `data-test-field-for` and the
`--field-for__…` testing classes.

</div>
