# @ember-formwright/millwork

## 4.0.0

### Minor Changes

- 41f1bf4: Add `@ember-formwright/millwork`, a model adapter for Millwork shapes. A form reads and writes nested paths through shapes and shape arrays. A write inside a value replaces the value with `with()`. Reset calls `rollback()`, and a nested form over a nested shape rolls back only its path. A nested form saves when its shape is dirty.

### Patch Changes

- @ember-formwright/ember@4.0.0
