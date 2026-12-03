---
'@ember-formwright/test-support': minor
---

`FormHarness` and `FieldHarness` (and every field harness) now extend `ComponentHarness` from `@harnessed-ts/core`. All names, methods and return types stay the same, so your tests continue to work.

Import `@harnessed-ts/should/register` once in `tests/test-helper.ts` to use `should` assertions:

- `await form.email.read('value').should.equal('ada@example.com')` asserts on a getter. `read(name)` gives a `should` to each getter.
- `await form.should.not.be.absent()` and `await form.email.should.be.absent()` assert on the form or field element.
- Every method has a `should`: `await form.owner.options.should.eql(['Ada', 'Grace'])`.

A form or field harness finds one element, so `nth(0)` returns the harness and other indexes throw.
