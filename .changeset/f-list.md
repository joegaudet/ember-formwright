---
'@ember-formwright/ember': minor
'@ember-formwright/test-support': minor
---

Add `f.List`, which edits an array of objects. Each item is a nested form, keyed by its object, so an edit stays with its item when the item moves. Add, remove and move write a new array, make the form dirty, and reset puts the array back. A root error at `lines.1.quantity` shows on the quantity field of item 2. The item buttons have accessible names with the item number. Test support adds `ListHarness` and the `@list` decorator.
