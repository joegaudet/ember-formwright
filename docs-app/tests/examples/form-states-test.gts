import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import ShipmentForm, { createModel } from 'docs-app/examples/form-states'
import { ShipmentHarness } from 'docs-app/tests/harnesses/form-states'

module('Example | form-states', function (hooks) {
  setupRenderingTest(hooks)

  test('disabled and readonly reach every field', async function () {
    const model = createModel()
    await render(<template><ShipmentForm @model={{model}} /></template>)
    const shipment = new ShipmentHarness()

    await shipment.tracking.read('isDisabled').should.be.false()
    await shipment.setMode('disabled')
    await shipment.tracking.read('isDisabled').should.be.true()
    await shipment.carrier.read('isDisabled').should.be.true()

    await shipment.setMode('readonly')
    await shipment.tracking.controlAttribute('readonly').should.not.be.null()
    // A select has no readonly, so it disables.
    await shipment.carrier.read('isDisabled').should.be.true()
    await a11yAudit()
  })
})
