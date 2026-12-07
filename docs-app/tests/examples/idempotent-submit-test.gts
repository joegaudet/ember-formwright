import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import OrderForm, { createModel } from 'docs-app/examples/idempotent-submit'
import { OrderHarness } from 'docs-app/tests/harnesses/idempotent-submit'

module('Example | idempotent-submit', function (hooks) {
  setupRenderingTest(hooks)

  test('a retry after a lost response saves one order', async function (assert) {
    const model = createModel()
    await render(<template><OrderForm @model={{model}} /></template>)
    const order = new OrderHarness()

    await order.loseNextResponse()
    await order.submit()
    await order.read('saveMessage').should.equal('The network lost the response. Submit again.')
    assert.deepEqual(order.orders, ['Order 1: 1 × TBL-OAK-180'], 'the server saved the order')

    await order.submit()
    await order.read('saveMessage').should.equal('Order 1 is saved. The server sent it again.')
    assert.deepEqual(order.orders, ['Order 1: 1 × TBL-OAK-180'], 'the retry saved nothing')

    await order.qty.fillIn(2)
    await order.submit()
    await order.read('saveMessage').should.equal('Order 2 is saved.')
    assert.deepEqual(order.orders, ['Order 1: 1 × TBL-OAK-180', 'Order 2: 2 × TBL-OAK-180'])
    await a11yAudit()
  })
})
