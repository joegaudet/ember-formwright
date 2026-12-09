import { FormHarness, InputHarness, RadioHarness, field } from '@ember-formwright/test-support'

/** Adds a read of the horizontal layout's two columns. */
export class ColumnsHarness extends InputHarness {
  get hasLabelColumn(): boolean {
    return (
      this.element.querySelector(':scope > .fw-horizontal-label + .fw-horizontal-body') !== null
    )
  }
}

export class MemberHarness extends FormHarness {
  static formName = 'member'
  @field(ColumnsHarness) declare email: ColumnsHarness
  @field(RadioHarness) declare role: RadioHarness
}
