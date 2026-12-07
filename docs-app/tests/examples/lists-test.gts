import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import {
  FormHarness,
  InputHarness,
  NumberHarness,
  field,
  list,
  type ListHarness,
} from '@ember-formwright/test-support'
import OrderForm, { createModel } from 'docs-app/examples/lists'

class LineHarness extends FormHarness {
  @field(InputHarness) declare sku: InputHarness
  @field(NumberHarness) declare quantity: NumberHarness
}

class OrderHarness extends FormHarness {
  static formName = 'order'
  @list(LineHarness) declare lines: ListHarness<LineHarness>
}

module('Example | lists', function (hooks) {
  setupRenderingTest(hooks)

  test('add, edit, validate by item, and reset', async function (assert) {
    const model = createModel()
    const [oak] = model.lines
    await render(<template><OrderForm @model={{model}} /></template>)
    const ui = new OrderHarness()

    assert.strictEqual(ui.lines.length, 1)
    await ui.lines.add()
    assert.strictEqual(ui.lines.length, 2)
    await ui.submit()
    assert.deepEqual(ui.lines.item(1).sku.errors, ['Enter a SKU'])

    await ui.lines.item(1).sku.fillIn('WALNUT')
    assert.deepEqual(ui.lines.item(1).sku.errors, [])

    await ui.reset()
    assert.deepEqual(model.lines, [oak], 'reset brings back the first array')
    await a11yAudit()
  })
})
