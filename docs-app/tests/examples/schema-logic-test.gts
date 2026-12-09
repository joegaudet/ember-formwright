import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import { SchemaFormHarness, testElement } from '@ember-formwright/test-support'
import CheckoutForm, { createModel } from 'docs-app/examples/schema-logic'

module('Example | schema-logic', function (hooks) {
  setupRenderingTest(hooks)

  test('the fields follow the values', async function () {
    const model = createModel()
    await render(<template><CheckoutForm @model={{model}} /></template>)
    const ui = new SchemaFormHarness()

    await testElement('fw-field', 'seats').should.be.absent() // a rule hides seats for starter
    await ui.field('plan').select('team')
    await testElement('fw-field', 'seats').should.not.be.absent()

    await testElement('fw-field', 'postcode').should.be.absent()
    await ui.field('country').select('CA')
    await testElement('fw-field', 'postcode').should.not.be.absent() // else: other countries get a postcode

    await ui.field('gift').check()
    await testElement('fw-field', 'message').should.not.be.absent() // a gift shows its message field
    await a11yAudit()
  })
})
