---
'@ember-formwright/ember': patch
'@ember-formwright/test-support': patch
---

Accept Switchyard 0.8 and Harnessed 0.11. An app on these versions now gets one copy of each.

- `@ember-formwright/ember` accepts `@switchyard-ts/core` and `@switchyard-ts/ember` at `>=0.1.0 <0.9.0`. Before, it accepted only `^0.1.0`.
- `@ember-formwright/test-support` accepts `@harnessed-ts/core` at `^0.10.0 || ^0.11.0`.

The ranges keep the old versions, so an app on Switchyard 0.1 or Harnessed 0.10 continues to work. The gate passes with Switchyard 0.8.0 and Harnessed 0.11.0, with no change to the code. The maintainer can change the ranges to accept only the new versions.
