import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'

/** Adds a read of where the custom layout puts the errors. */
export class StackedHarness extends InputHarness {
  get errorsAreAboveControl(): boolean {
    return this.element.querySelector(':scope > .fw-errors + .fw-control-area') !== null
  }
}

export class AccountHarness extends FormHarness {
  static formName = 'account'
  @field(StackedHarness) declare username: StackedHarness
}
