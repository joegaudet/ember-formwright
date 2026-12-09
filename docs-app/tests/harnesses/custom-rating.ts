import { click } from '@ember/test-helpers'
import { FormHarness, FieldHarness, field } from '@ember-formwright/test-support'

/** A custom control gets its own harness: subclass FieldHarness. */
export class RatingHarness extends FieldHarness {
  static controls = ['rating', 'custom']

  get value(): number {
    return this.element.querySelectorAll('.star.is-lit').length
  }

  async rate(stars: number): Promise<void> {
    await click(this.element.querySelector(`[data-test-fw-option="${stars}"]`)!)
  }
}

export class FeedbackHarness extends FormHarness {
  static formName = 'feedback'
  @field(RatingHarness) declare quality: RatingHarness
  @field(RatingHarness) declare support: RatingHarness
}
