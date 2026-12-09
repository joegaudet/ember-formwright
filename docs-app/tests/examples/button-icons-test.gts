import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import ProfileForm, { createModel } from 'docs-app/examples/button-icons'
import { ProfileHarness } from 'docs-app/tests/harnesses/button-icons'

module('Example | button icons', function (hooks) {
  setupRenderingTest(hooks)

  test('each button shows its icon beside its words', async function () {
    const model = createModel()
    await render(<template><ProfileForm @model={{model}} /></template>)
    const profile = new ProfileHarness()

    await profile.read('submitText').should.equal('Save')
    await profile.read('submitHasIcon').should.equal(true)
    await profile.read('resetHasIcon').should.equal(true)
    await a11yAudit()
  })
})
