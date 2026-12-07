import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { findAll, render } from '@ember/test-helpers'
import { SchemaFormHarness } from '@ember-formwright/test-support'
import ProfileForm, { createModel } from 'docs-app/examples/schema-hints'

module('Example | schema-hints', function (hooks) {
  setupRenderingTest(hooks)

  test('hints set labels, order and controls, and a block field replaces one field', async function (assert) {
    const model = createModel()
    await render(<template><ProfileForm @model={{model}} /></template>)
    const ui = new SchemaFormHarness()

    const order = findAll('[data-test-fw-field]').map(el => el.getAttribute('data-test-fw-field'))
    assert.deepEqual(order, ['handle', 'color', 'bio'], 'ordered by hint; internalId is hidden')
    assert.strictEqual(ui.field('handle').label, 'Handle')
    assert.strictEqual(ui.field('bio').type, 'textarea')
    assert.strictEqual(ui.field('color').label, 'Favorite color')

    await ui.field('handle').fillIn('Not Valid')
    await ui.submit()
    assert.strictEqual(ui.errorsAt('handle').length, 1)
    await a11yAudit()
  })
})
