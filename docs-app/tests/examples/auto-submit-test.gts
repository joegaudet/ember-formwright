import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import PreferencesForm, { createModel } from 'docs-app/examples/auto-submit'
import { PreferencesHarness } from 'docs-app/tests/harnesses/auto-submit'

module('Example | auto-submit', function (hooks) {
  setupRenderingTest(hooks)

  test('every change saves', async function (assert) {
    const model = createModel()
    await render(<template><PreferencesForm @model={{model}} /></template>)
    const preferences = new PreferencesHarness()

    await preferences.digest.select('daily')
    await preferences.read('saveMessage').should.equal('All changes saved')
    await preferences.read('isDirty').should.be.false()

    await preferences.newsletter.uncheck()
    assert.false(model.newsletter)
    await a11yAudit()
  })
})
