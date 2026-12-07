---
'@ember-formwright/test-support': patch
---

Add `part()` to `FormHarness` and `FieldHarness`, and `testElement()`. They give a harness for one `data-test-*` element, with a `should` on each read. Add `attribute()` to both harnesses, `legend` to `FormHarness`, and `hasControl` and `popover` to `FieldHarness`. Tests use them in place of raw DOM queries.
