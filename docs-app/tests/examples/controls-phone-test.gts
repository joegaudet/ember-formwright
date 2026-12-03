import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import { FormHarness, field } from '@ember-formwright/test-support'
import { PhoneHarness } from '@ember-formwright/maskito/test-support'
import ContactForm, { createModel } from 'docs-app/examples/controls-phone'

class ContactHarness extends FormHarness {
  static formName = 'contact'
  @field(PhoneHarness) declare phone: PhoneHarness
  @field(PhoneHarness) declare mobile: PhoneHarness
  @field(PhoneHarness) declare office: PhoneHarness
}

module('Example | controls-phone', function (hooks) {
  setupRenderingTest(hooks)

  test('masks as you type, stores E.164, validates', async function (assert) {
    const model = createModel()
    await render(<template><ContactForm @model={{model}} /></template>)
    const contact = new ContactHarness()

    // The stored number, formatted.
    await contact.phone.read('value').should.equal('+1 212 555-0123')

    await contact.mobile.fillIn('07700900123')
    await contact.mobile.read('value').should.equal('+44 7700 900123')
    assert.strictEqual(model.mobile, '+447700900123')

    await contact.office.fillIn('+33612')
    await contact.submit()
    await contact.office.read('errors').should.eql(['That number looks off'])

    await contact.office.fillIn('+33612345678')
    assert.strictEqual(model.office, '+33612345678')
    await contact.office.read('errors').should.eql([])
    await a11yAudit()
  })
})
