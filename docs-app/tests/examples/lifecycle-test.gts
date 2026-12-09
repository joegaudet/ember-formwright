import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import InviteForm, { createModel } from 'docs-app/examples/lifecycle'
import { InviteHarness } from 'docs-app/tests/harnesses/lifecycle'

module('Example | lifecycle', function (hooks) {
  setupRenderingTest(hooks)

  test('hooks run in order', async function () {
    const model = createModel()
    await render(<template><InviteForm @model={{model}} /></template>)
    const invite = new InviteHarness()

    await invite.submit()
    await invite.read('hookLog').should.eql(['didNotSubmit(email)'])

    await invite.email.fillIn('ada@example.com')
    await invite.submit()
    await invite
      .read('hookLog')
      .should.eql([
        'didNotSubmit(email)',
        'onChange(email, "ada@example.com")',
        'willSubmit → true',
        'onSubmit(ada@example.com)',
        'didSubmit',
      ])
    await a11yAudit()
  })
})
