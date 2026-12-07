import { click, find } from '@ember/test-helpers'
import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'

export class ProfileHarness extends FormHarness {
  static formName = 'profile'
  @field(InputHarness) declare name: InputHarness

  /** The example's badge that shows `f.state.status`. */
  get badge(): string | undefined {
    return find('.status-badge')?.textContent?.trim()
  }

  /** The example's summary line, one for each status. */
  get summary(): string | undefined {
    return find('[data-test-summary]')?.textContent?.trim()
  }

  /** The example's note about the last save. */
  get note(): string | undefined {
    return find('.status-note')?.textContent?.trim()
  }

  /** Ticks the example's "fail the next save" box. */
  async failNextSave(): Promise<void> {
    await click(find('[data-test-fail-next]')!)
  }
}
