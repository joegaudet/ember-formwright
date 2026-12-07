---
'@ember-formwright/json-schema': minor
'@ember-formwright/ember': minor
'@ember-formwright/test-support': minor
---

Add `<SchemaForm>` and `<SchemaFields>`. `<SchemaForm @schema @model>` renders a complete form from a JSON Schema: a field for each property, with the control of its type, a nested form for each object, an `f.List` for each array of objects, and the schema as the validator. With no `@model`, it makes one from the `default` of each field. `<SchemaFields @form={{f}} @schema>` renders only the fields, inside a form that the app owns. A block field, `<s.Field @for="address">`, replaces the generated field at its path. Each `f.List` item also yields `List`. Test support adds `SchemaFormHarness`, which finds a field by its full path (`address.city`, `lines.0.sku`) and picks the harness of its control.
