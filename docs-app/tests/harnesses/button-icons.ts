import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'

export class ProfileHarness extends FormHarness {
  static formName = 'profile'
  @field(InputHarness) declare name: InputHarness

  // The text of each built-in button, and whether it has an icon.
  get submitText() {
    return this.element.querySelector('[data-test-fw-submit]')?.textContent?.trim()
  }
  get submitHasIcon() {
    return Boolean(this.element.querySelector('[data-test-fw-submit] > svg.fw-icon'))
  }
  get resetHasIcon() {
    return Boolean(this.element.querySelector('[data-test-fw-reset] > svg.fw-icon'))
  }
}
