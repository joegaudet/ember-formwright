import { FormHarness, CheckboxHarness, field } from '@ember-formwright/test-support'

/** Adds a read of where the layout puts the label. */
export class CheckboxAfterHarness extends CheckboxHarness {
  get labelIsAfterControl(): boolean {
    return this.element.querySelector(':scope > .fw-control-area + label') !== null
  }
}

export class SettingsHarness extends FormHarness {
  static formName = 'settings'
  @field(CheckboxAfterHarness) declare digest: CheckboxAfterHarness
  @field(CheckboxAfterHarness) declare mentions: CheckboxAfterHarness
}
