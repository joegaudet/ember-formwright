import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import ProductForm, { createModel } from 'docs-app/examples/nested-forms'
import { ProductHarness } from 'docs-app/tests/harnesses/nested-forms'

module('Example | nested-forms', function (hooks) {
  setupRenderingTest(hooks)

  test('children validate with the root and save after it', async function (assert) {
    const model = createModel()
    await render(<template><ProductForm @model={{model}} /></template>)
    const product = new ProductHarness()

    await product.warehouse.city.fillIn('')
    await product.submit()
    await product.name.read('errors').should.eql(['Name the product'])
    await product.warehouse.city.read('errors').should.eql(['Where is it stocked?'])

    await product.name.fillIn('Teapot')
    await product.warehouse.city.fillIn('Antwerp')
    await product.submit()
    assert.strictEqual(model.saved, 1)
    assert.strictEqual(model.warehouse.saved, 1)
    await product
      .read('saveLog')
      .should.eql(['product saved', 'warehouse saved (after its parent)'])
    await a11yAudit()
  })
})
