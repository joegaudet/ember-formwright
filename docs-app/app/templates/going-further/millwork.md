# Millwork

With [Millwork](https://ember-workbench.dev/millwork/), a form edits a shape. A shape is a nested
structure that records each change by path and rolls back by path. `@ember-formwright/millwork`
gives the adapter. The form reads and writes nested paths, shows the dirty state of the shape,
and resets it with `rollback()`.

<Example @name="data-millwork" @title="Editing a nested shape" @noModel={{true}} />

## Setup

1. **Install** the adapter next to Millwork:

   ```bash
   npm install @ember-formwright/millwork @millwork-ts/core
   ```

2. **Use the adapter** in one form, or in all forms:

   ```ts
   // app/app.ts
   import { setDefaultAdapter } from '@ember-formwright/ember'
   import { millworkAdapter } from '@ember-formwright/millwork'

   setDefaultAdapter(millworkAdapter)
   ```

   ```hbs
   <Form @model={{@order}} @adapter={{millworkAdapter}} as |f|>
     <f.Field @for='shipTo.city' @label='City' />
     <f.Field @for='items.0.sku' @label='SKU' />
     <f.Submit />
     <f.Reset />
   </Form>
   ```

## What the form does

| The form does      | The shape gets                                                                         |
| ------------------ | -------------------------------------------------------------------------------------- |
| read / write       | the dotted path, through nested shapes and shape arrays (`shipTo.city`, `items.0.sku`) |
| write in a value   | a new value from `value.with({...})`, set on the nearest shape field                   |
| submit             | `@onSubmit`, or `model.save()` if the model has one                                    |
| reset              | `shape.rollback()`                                                                     |
| save a nested form | when its shape `isDirty`                                                               |

A value is immutable, so a field never writes into it. For `contact.name`, where `contact` is a
value, the adapter sets `contact` to `contact.with({ name })`.

## Rolling back one path

A nested form over a nested shape rolls back only that shape. In the example above, the
**Reset** in "Ship to" calls `order.shipTo.rollback()`. The edits to the contact and the items
stay. The outer **Reset** calls `order.rollback()` and puts back all of the order.

<div class="callout">

A shape compares with the value that it came from. A submit does not change that value, so a
reset after a save goes back to the first value. To start again from the saved value, make a
new shape, for example with `Order.fromRaw(saved)`.

</div>

## Validators from a contract

`@validator` takes any [Standard Schema](https://standardschema.dev/). Millwork codegen makes
one validator for each type in an API contract:

1. Generate the validators with `millwork-codegen`. See the
   [codegen guide](https://ember-workbench.dev/millwork/codegen/).
2. Pass the validator of the type to `@validator`:

   ```gts
   import { validators } from './contract/validators'

   <template>
     <Form
       @model={{@address}}
       @adapter={{millworkAdapter}}
       @validator={{validators.Address}}
       as |f|
     >
       <f.Field @for="city" @label="City" />
     </Form>
   </template>
   ```

Each issue has a path such as `['items', 0, 'sku']`. The form shows it on the field for
`items.0.sku`. An issue with no field shows in `<f.Errors />`.

<div class="callout">

`shapeSchema(Address)` from `@millwork-ts/core` checks raw JSON. It does not check a shape. The generated
validators also accept a shape. To use `shapeSchema` on a shape, give it `rawOf(model)`.

</div>
