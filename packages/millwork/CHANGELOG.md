# @ember-formwright/millwork

## 4.1.0

### Patch Changes

- Updated dependencies [af82ccc]
- Updated dependencies [1ca327e]
  - @ember-formwright/ember@4.1.0

## 4.0.1

### Patch Changes

- 4123c2f: Publish through OIDC trusted publishing only, with the Ember Workbench release kit. Each version from this release on has npm provenance.
- Updated dependencies [4123c2f]
  - @ember-formwright/ember@4.0.1

## 4.0.0

### Minor Changes

- 41f1bf4: Add `@ember-formwright/millwork`, a model adapter for Millwork shapes. A form reads and writes nested paths through shapes and shape arrays. A write inside a value replaces the value with `with()`. Reset calls `rollback()`, and a nested form over a nested shape rolls back only its path. A nested form saves when its shape is dirty.

### Patch Changes

- @ember-formwright/ember@4.0.0
