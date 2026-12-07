# Accessibility testing

Run [axe](https://github.com/dequelabs/axe-core) at the end of every form test, when the form is
in the state to check. Every example in this guide does, so its **Test** tab shows the pattern.

```bash
npm install --save-dev ember-a11y-testing
```

```ts
import { a11yAudit } from 'ember-a11y-testing/test-support'

test('a failed signup', async function () {
  await render(<template><Signup /></template>)
  const signup = new SignupForm()

  await signup.submit()
  await signup.email.read('errors').should.eql(['Enter your email'])
  await a11yAudit() // with the errors showing
})
```

Audit the first render and each state that a user sees after it. For example, audit the form with
errors showing, with a callout open and while a file uploads.

## Harnesses and ARIA

The [harnesses](../going-further/testing.md) find fields through `data-test-fw-*` selectors, not
through ARIA. So a harness test that passes does not prove that a field is accessible. Use the
field readers to assert the ARIA that you rely on. `field.control` is the element that a field's
label points at:

```ts
await signup.submit()
await signup.email.read('isFocused').should.be.true()
await signup.email.controlAttribute('aria-invalid').should.equal('true')
await signup.email.read('descriptions').should.eql(['Work address', 'Enter your email'])
```

`descriptions` reads the texts that `aria-describedby` points at: the hint and the errors.

The [overview](overview.md) example's test checks focus, `aria-describedby` and the live
region this way.
