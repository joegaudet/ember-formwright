# Hints and overrides

A schema says what the data is. Hints say how the form shows it. Put hints in the schema, under
`x-formwright`, or pass them from the app with `@hints`. Validators ignore the `x-formwright`
keyword.

<Example @name="schema-hints" @title="Hints and a block field" />

## Hints

| Hint          | What it does                                                     |
| ------------- | ---------------------------------------------------------------- |
| `label`       | The label. It wins over `title`.                                 |
| `hint`        | The hint under the field. It wins over `description`.            |
| `placeholder` | The placeholder of the control.                                  |
| `control`     | A control name, for example `"color"` or `"power-select"`.       |
| `order`       | The position of the field. Fields with no order go last.         |
| `hidden`      | Do not render the field.                                         |
| `multiline`   | A `textarea` for a string.                                       |
| `rule`        | Hide or disable the field from a value. See [Logic](./logic.md). |

`@hints` takes the same keys, by path: `{ 'address.city': { label: 'Town' } }`. A hint in
`@hints` wins over the same hint in the schema.

## Block fields

To change one field more than a hint can, write it yourself. `<s.Field @for="color">` replaces
the generated field at that path, in the same place. It takes the arguments of `f.Field`, so it
can use any control:

```gts
<SchemaForm @schema={{profile}} @model={{@model}} as |s|>
  <s.Field @for="color" @control="color" @label="Favorite color" />
</SchemaForm>
```

The schema still validates the field. A block field for a path that is not in the schema shows
a warning in development. Block fields work for paths outside lists.
