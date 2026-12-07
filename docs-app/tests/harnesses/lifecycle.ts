import { findAll } from '@ember/test-helpers'
import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'

export class InviteHarness extends FormHarness {
  static formName = 'invite'
  @field(InputHarness) declare email: InputHarness

  /** The example's list of the hooks it called, in order. */
  get hookLog(): string[] {
    return findAll('.hook-log li').map(li => li.textContent!.trim())
  }
}
