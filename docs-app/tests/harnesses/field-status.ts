import { find } from '@ember/test-helpers'
import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'

export class AccountHarness extends FormHarness {
  static formName = 'account'
  @field(InputHarness) declare username: InputHarness

  /** The badge the example's layout shows beside the field. */
  get badge(): string | undefined {
    return find('.status-badge')?.textContent?.trim()
  }

  /** The example's status line, with the badge and its explanation. */
  get statusLine(): string | undefined {
    return find('.status')?.textContent?.replace(/\s+/g, ' ').trim()
  }
}
