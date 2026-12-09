import { click, find } from '@ember/test-helpers'
import { FormHarness, InputHarness, SelectHarness, field } from '@ember-formwright/test-support'

export class ShipmentHarness extends FormHarness {
  static formName = 'shipment'
  @field(SelectHarness) declare carrier: SelectHarness
  @field(InputHarness) declare tracking: InputHarness

  /** Picks a mode in the example's own switch, above the form. */
  async setMode(mode: 'editable' | 'disabled' | 'readonly'): Promise<void> {
    await click(find(`[data-test-mode="${mode}"]`)!)
  }
}
