---
'@ember-formwright/test-support': patch
---

The harnesses read more of a form without raw DOM queries:

- `part()` on `FormHarness` and `FieldHarness`, and `testElement()`, give a `PartHarness` for one `data-test-*` element. Each read of a `PartHarness` has a `should`.
- `attribute()` on `FormHarness` and `FieldHarness`, `legend` and `fieldPaths` on `FormHarness`.
- `hasControl`, `popover` and `clickControl()` on `FieldHarness`, and `selectedText` on `SelectHarness`.
- `addButton` and `itemButton()` on `ListHarness`, and `selectedBranch()` and `selectBranch()` on `SchemaFormHarness`.
