import { find } from '@ember/test-helpers'
import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'

export class InlineHarness extends FormHarness {
  static formName = 'inline'
  @field(InputHarness) declare name: InputHarness
}

export class CalloutHarness extends FormHarness {
  static formName = 'callout'
  @field(InputHarness) declare phone: InputHarness

  /** Whether the callout shows its editor in a native popover. */
  get hasPopover(): boolean {
    return find('[popover]') !== null
  }
}
