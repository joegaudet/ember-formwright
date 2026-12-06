---
'@ember-formwright/ember': minor
'@ember-formwright/json-schema': minor
---

Add `hasControl(name)`, which tells if a control is registered and never throws. `@ember-formwright/json-schema` adds `fieldsOf(schema, { hints })`, which gives one descriptor for each property of a JSON Schema: its label, its control names (best first), its options, and the fields of an object or a list item. `pickControl(names)` takes the first registered name, so an app with Joinery gets Joinery's `switch`, `date-picker` and `combobox`. `x-formwright` in the schema, and `hints` by path, set the control, label, hint, placeholder, order and hidden state of a field.
