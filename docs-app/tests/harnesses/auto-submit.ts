import { find } from '@ember/test-helpers'
import { FormHarness, CheckboxHarness, RadioHarness, field } from '@ember-formwright/test-support'

export class PreferencesHarness extends FormHarness {
  static formName = 'preferences'
  @field(CheckboxHarness) declare newsletter: CheckboxHarness
  @field(RadioHarness) declare digest: RadioHarness

  /** The example's save message, below the form. */
  get saveMessage(): string | undefined {
    return find('.status')?.textContent?.trim()
  }
}
