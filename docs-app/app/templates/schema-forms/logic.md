# Logic

A schema can say that a field shows, or is required, only for some values. Schema forms follow
this logic as the user types. The validator applies the same logic on submit.

<Example @name="schema-logic" @title="Fields that follow the values" />

## What the form follows

| Schema               | What the form does                                                  |
| -------------------- | ------------------------------------------------------------------- |
| `if`, `then`, `else` | Shows the fields and the required marks of the branch that matches. |
| `dependentRequired`  | Marks the dependent fields required when the key has a value.       |
| `dependentSchemas`   | Shows the fields of the dependent schema when the key has a value.  |
| `oneOf`, `anyOf`     | Shows a branch picker, then the fields of the chosen branch.        |
| `allOf`              | Merges the parts, with the logic of each part.                      |
| `not`                | Validates only. It changes no field.                                |

The `if` of each part of an `allOf` applies on its own. So one schema can hold many
conditions.

## Branches

A `oneOf` or `anyOf` of objects gets a branch picker, with the `title` of each branch. The
fields of the chosen branch show under it. When each branch has a `const` on the same property,
for example `kind`, that property picks the branch, and the form shows no picker.

## Rules

A rule hides or disables a field from the value of another field. Write it in the hints:

```json
"seats": {
  "type": "integer",
  "x-formwright": {
    "rule": { "effect": "hide", "when": { "path": "plan", "schema": { "const": "starter" } } }
  }
}
```

`effect` is `hide` or `disable`. `when.schema` is a JSON Schema that the value at `when.path`
must match.

A field that the logic hides keeps its value in the model.
