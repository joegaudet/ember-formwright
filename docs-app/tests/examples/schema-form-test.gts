import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import { SchemaFormHarness } from '@ember-formwright/test-support'
import SignupForm, { createModel } from 'docs-app/examples/schema-form'

module('Example | schema-form', function (hooks) {
  setupRenderingTest(hooks)

  test('the schema gives the fields and the validation', async function (assert) {
    const model = createModel()
    await render(<template><SignupForm @model={{model}} /></template>)
    const ui = new SchemaFormHarness()

    assert.strictEqual(ui.field('startsOn').label, 'Starts on')
    assert.strictEqual(ui.field('plan').type, 'radio')
    assert.strictEqual(ui.field('notes').type, 'textarea')
    assert.strictEqual(ui.field('address.city').label, 'City')

    await ui.submit()
    assert.deepEqual(ui.errorsAt('name'), ['Enter 2 characters or more'])

    await ui.field('name').fillIn('Ada')
    await ui.field('email').fillIn('ada@example.com')
    await ui.field('plan').select('team')
    await ui.list('contacts').add()
    await ui.field('contacts.0.name').fillIn('Grace')
    await ui.submit()
    assert.deepEqual(ui.errorsAt('name'), [])
    assert.strictEqual(model['plan'], 'team')
    assert.deepEqual(model['contacts'], [{ name: 'Grace' }])
    await a11yAudit()
  })
})
