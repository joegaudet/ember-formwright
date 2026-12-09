import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import SettingsForm, { createModel } from 'docs-app/examples/layouts-checkbox-after'
import { SettingsHarness } from 'docs-app/tests/harnesses/layouts-checkbox-after'

module('Example | layouts-checkbox-after', function (hooks) {
  setupRenderingTest(hooks)

  test('each checkbox comes before its label', async function (assert) {
    const model = createModel()
    await render(<template><SettingsForm @model={{model}} /></template>)
    const settings = new SettingsHarness()

    await settings.mentions.read('labelIsAfterControl').should.be.true()
    await settings.mentions.read('label').should.equal("Email me when I'm mentioned")
    await settings.mentions.check()
    await settings.digest.uncheck()
    assert.true(model.mentions)
    assert.false(model.digest)
    await a11yAudit()
  })
})
