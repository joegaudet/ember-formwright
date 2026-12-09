import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import ContactCard, { createModel } from 'docs-app/examples/inline-editing'
import { InlineHarness, CalloutHarness } from 'docs-app/tests/harnesses/inline-editing'

module('Example | inline-editing', function (hooks) {
  setupRenderingTest(hooks)

  test('click a value, edit it, apply it', async function (assert) {
    const model = createModel()
    await render(<template><ContactCard @model={{model}} /></template>)
    const inline = new InlineHarness()
    const callout = new CalloutHarness()

    await inline.name.read('displayText').should.equal('Grace Hopper')
    await inline.name.edit()
    await inline.name.fillIn('Amazing Grace')
    await inline.name.commit()
    assert.strictEqual(model.name, 'Amazing Grace')

    await callout.phone.read('displayText').should.equal('Add a phone number')
    await callout.phone.edit()
    await callout.read('hasPopover').should.be.true() // edits in a native popover
    await callout.phone.fillIn('555-0100')
    await callout.phone.cancel()
    assert.strictEqual(model.phone, '', 'cancel discards the edit')
    await a11yAudit()
  })
})
