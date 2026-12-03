import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'
import AccountForm, { createModel } from 'docs-app/examples/layouts-custom'

/** Adds a read of where the custom layout puts the errors. */
class StackedHarness extends InputHarness {
  get errorsAreAboveControl(): boolean {
    return this.element.querySelector(':scope > .fw-errors + .fw-control-area') !== null
  }
}

class AccountHarness extends FormHarness {
  static formName = 'account'
  @field(StackedHarness) declare username: StackedHarness
}

module('Example | layouts-custom', function (hooks) {
  setupRenderingTest(hooks)

  test('errors above the control, still announced and still wired', async function () {
    const model = createModel()
    await render(<template><AccountForm @model={{model}} /></template>)
    const account = new AccountHarness()

    await account.submit()
    await account.username.read('errorsAreAboveControl').should.be.true()
    await account.username.read('errors').should.eql(['At least 3 characters'])
    await account.username
      .read('descriptions')
      .should.eql(['Shown on your profile', 'At least 3 characters'])
    await a11yAudit()

    await account.username.fillIn('ada')
    await account.username.read('errors').should.eql([])
  })
})
