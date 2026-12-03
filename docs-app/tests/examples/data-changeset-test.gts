import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { find, render } from '@ember/test-helpers'
import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'
import AccountForm, { createModel } from 'docs-app/examples/data-changeset'

class AccountHarness extends FormHarness {
  static formName = 'account'
  @field(InputHarness) declare username: InputHarness
  @field(InputHarness) declare email: InputHarness

  /** The example's line that shows the saved model, below the form. */
  get savedLine(): string | undefined {
    return find('.status')?.textContent?.replace(/\s+/g, ' ').trim()
  }
}

module('Example | data-changeset', function (hooks) {
  setupRenderingTest(hooks)

  test('edits stay in the changeset until a valid submit', async function () {
    const changeset = createModel()
    await render(<template><AccountForm @model={{changeset}} /></template>)
    const account = new AccountHarness()

    await account.username.fillIn('grace')
    // The model is untouched while editing.
    await account.read('savedLine').should.equal('Saved username: ada')

    await account.email.fillIn('not an email')
    await account.submit()
    await account.email.read('errors').should.eql(['Enter an email address'])
    // An invalid changeset is not saved.
    await account.read('savedLine').should.equal('Saved username: ada')

    await account.email.fillIn('grace@example.com')
    await account.submit()
    await account.read('savedLine').should.equal('Saved username: grace')

    await account.username.fillIn('hopper')
    await account.reset()
    // Reset rolls the changeset back.
    await account.username.read('value').should.equal('grace')
    await a11yAudit()
  })
})
