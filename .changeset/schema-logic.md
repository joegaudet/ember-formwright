---
'@ember-formwright/json-schema': minor
---

Schema forms follow the logic of the schema as the user types. `if`/`then`/`else` (also inside `allOf`), `dependentRequired`, `dependentSchemas` and draft-07 `dependencies` show and hide fields and change the required marks. A `oneOf` or `anyOf` of objects renders the fields of one branch: a `const` discriminator picks the branch from the value, else a branch picker (a control from the control map) picks it. `x-formwright.rule` shows, hides, enables or disables a field when the value at a path matches a schema. `activeFields`, `logicOf` and `matches` are exported. Labels keep acronyms in capitals (`US`, `IBAN`).
