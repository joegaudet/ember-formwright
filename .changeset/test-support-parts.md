---
'@ember-formwright/test-support': patch
---

Add `part()` to `FormHarness` and `FieldHarness`, and `testElement()`. They give a harness for one `data-test-*` element, with a `should` on each read. Tests use them in place of raw DOM queries.
