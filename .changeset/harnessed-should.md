---
'@ember-formwright/test-support': minor
---

`FormHarness` and `FieldHarness` (and every field harness) now extend `ComponentHarness` from `@harnessed-ts/core`. All names, methods and return types stay the same, so your tests continue to work.

Import `@harnessed-ts/should/register` once in `tests/test-helper.ts` to use `should` assertions:

- `await form.email.read('value').should.equal('ada@example.com')` asserts on a getter. `read(name)` gives a `should` to each getter.
- `await form.should.not.be.absent()` and `await form.email.should.be.absent()` assert on the form or field element.
- Every method has a `should`: `await form.owner.options.should.eql(['Ada', 'Grace'])`.

`read(name, ...args)` also calls a method that does not return a promise, such as `isActive('bold')`.

New field readers: `isFocused`, `hasLegend`, `descriptions` and `characterCount` getters, and the async methods `controlAttribute(name)` and `isOptionDisabled(key)`.

A form or field harness finds one element, so `nth(0)` returns the harness and other indexes throw.

Your own harness subclasses now inherit these members from `ComponentHarness`: `self`, `should`, `count()`, `isAbsent()`, `nth()`, `first()`, `last()`, `all()`, `each()`, `map()`, `filter()` and `read()`. If a subclass has a member with one of these names, rename it.
