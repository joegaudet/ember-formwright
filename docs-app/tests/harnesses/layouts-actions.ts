import { click, find } from '@ember/test-helpers'
import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'

export class DocHarness extends FormHarness {
  static formName = 'doc'
  @field(InputHarness) declare title: InputHarness

  /** Clicks the button in the right-hand actions group. */
  async delete(): Promise<void> {
    await click(this.element.querySelector('.fw-actions-right [data-test-fw-button]')!)
  }

  /** The example's notice after a delete. */
  get notice(): string | undefined {
    return find('[role="status"]')?.textContent?.trim()
  }
}
