import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { click, find, render } from '@ember/test-helpers'
import { FormHarness, InputHarness, SelectHarness, field } from '@ember-formwright/test-support'
import ShipmentForm, { createModel } from 'docs-app/examples/form-states'

class ShipmentHarness extends FormHarness {
  static formName = 'shipment'
  @field(SelectHarness) declare carrier: SelectHarness
  @field(InputHarness) declare tracking: InputHarness

  /** Picks a mode in the example's own switch, above the form. */
  async setMode(mode: 'editable' | 'disabled' | 'readonly'): Promise<void> {
    await click(find(`input[value="${mode}"]`)!)
  }
}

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
