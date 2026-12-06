---
'@ember-formwright/json-schema': minor
---

Add `@ember-formwright/json-schema`. `jsonSchema(schema, options)` gives a Standard Schema validator from a JSON Schema (2020-12 or draft-07), for a form's `@validator`. Each failed rule gives one error on the path of its field, with a message from the package catalog (`@ember-formwright/json-schema/messages`). A failed `oneOf` or `anyOf` keeps the errors of the closest branch only. With `context`, the app's translator translates the messages. It uses no `eval`, so it works under a strict Content Security Policy.
