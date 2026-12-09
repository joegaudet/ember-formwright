import { find } from '@ember/test-helpers'
import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'

export class ProfileHarness extends FormHarness {
  static formName = 'profile'
  @field(InputHarness) declare displayName: InputHarness
  @field(InputHarness) declare bio: InputHarness

  /** The example's save message, below the form. */
  get saveMessage(): string | undefined {
    return find('.status')?.textContent?.replace(/\s+/g, ' ').trim()
  }
}
