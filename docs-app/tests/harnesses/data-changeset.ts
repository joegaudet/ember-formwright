import { find } from '@ember/test-helpers'
import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'

export class AccountHarness extends FormHarness {
  static formName = 'account'
  @field(InputHarness) declare username: InputHarness
  @field(InputHarness) declare email: InputHarness

  /** The example's line that shows the saved model, below the form. */
  get savedLine(): string | undefined {
    return find('.status')?.textContent?.replace(/\s+/g, ' ').trim()
  }
}
