import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { click, render } from '@ember/test-helpers'
import { SchemaFormHarness } from '@ember-formwright/test-support'
import CheckoutForm, { createModel } from 'docs-app/examples/schema-logic'

module('Example | schema-logic', function (hooks) {
  setupRenderingTest(hooks)

  test('the fields follow the values', async function (assert) {
    const model = createModel()
    await render(<template><CheckoutForm @model={{model}} /></template>)
    const ui = new SchemaFormHarness()

    assert.dom('[data-test-fw-field="seats"]').doesNotExist('a rule hides seats for starter')
    await ui.field('plan').select('team')
    assert.dom('[data-test-fw-field="seats"]').exists()

    assert.dom('[data-test-fw-field="postcode"]').doesNotExist()
    await ui.field('country').select('CA')
    assert.dom('[data-test-fw-field="postcode"]').exists('else: other countries get a postcode')

    await click('[data-test-fw-field="gift"] input')
    assert.dom('[data-test-fw-field="message"]').exists('a gift shows its message field')
    await a11yAudit()
  })
})
