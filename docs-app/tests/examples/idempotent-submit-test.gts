import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { click, find, findAll, render } from '@ember/test-helpers'
import { FormHarness, NumberHarness, field } from '@ember-formwright/test-support'
import OrderForm, { createModel } from 'docs-app/examples/idempotent-submit'

class OrderHarness extends FormHarness {
  static formName = 'order'
  @field(NumberHarness) declare qty: NumberHarness

  /** The example's save message, below the form. */
  get saveMessage(): string | undefined {
    return find('.status')?.textContent?.trim()
  }

  /** The orders that the fake server saved. */
  get orders(): string[] {
    return findAll('.orders li').map(li => li.textContent!.trim())
  }

  /** Makes the fake network lose the response of the next save. */
  async loseNextResponse(): Promise<void> {
    await click('.network input')
  }
}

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
