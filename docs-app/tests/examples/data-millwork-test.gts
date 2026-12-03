import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import { FormHarness, InputHarness, field, form } from '@ember-formwright/test-support'
import OrderForm, { createModel } from 'docs-app/examples/data-millwork'

class ShipToHarness extends FormHarness {
  @field(InputHarness) declare city: InputHarness
}

class OrderHarness extends FormHarness {
  static formName = 'order'
  @field(InputHarness, 'contact.name') declare contact: InputHarness
  @field(InputHarness, 'items.0.sku') declare sku: InputHarness
  @form(ShipToHarness) declare shipTo: ShipToHarness
}

module('Example | data-millwork', function (hooks) {
  setupRenderingTest(hooks)

  test('edits a nested shape, shows dirty state and rolls back one path', async function (assert) {
    const model = createModel()
    await render(<template><OrderForm @model={{model}} /></template>)
    const order = new OrderHarness()

    await order.contact.fillIn('Grace')
    await order.sku.fillIn('B-2')
    await order.shipTo.city.fillIn('Delft')
    assert.true(order.isDirty)
    assert.true(model.isDirty)
    assert.strictEqual(model.contact.name, 'Grace')

    await order.shipTo.reset()
    assert.strictEqual(model.shipTo.city, 'Rotterdam', 'the nested form rolls back its path')
    assert.strictEqual(model.items[0]!.sku, 'B-2', 'the other edits stay')

    await order.reset()
    assert.false(model.isDirty)
    assert.false(order.isDirty)
    assert.strictEqual(order.contact.value, 'Ada')
    await a11yAudit()
  })
})
