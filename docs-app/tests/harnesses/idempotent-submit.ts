import { click, find, findAll } from '@ember/test-helpers'
import { FormHarness, NumberHarness, field } from '@ember-formwright/test-support'

export class OrderHarness extends FormHarness {
  static formName = 'order'
  @field(NumberHarness) declare qty: NumberHarness

  /** The example's save message, below the form. */
  get saveMessage(): string | undefined {
    return find('.status')?.textContent?.trim()
  }

  /** The orders that the fake server saved. */
  get orders(): string[] {
    return findAll('.orders li').map(li => li.textContent!.trim())
  }

  /** Makes the fake network lose the response of the next save. */
  async loseNextResponse(): Promise<void> {
    await click('.network [role="checkbox"]')
  }
}
