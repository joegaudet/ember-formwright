import { FormHarness, InputHarness, RadioHarness, field } from '@ember-formwright/test-support'

/** Adds a read of the errors' live region to the text input harness. */
export class NameHarness extends InputHarness {
  get errorsLive(): string | null | undefined {
    return this.element.querySelector('[data-test-fw-errors]')?.getAttribute('aria-live')
  }
}

/** Adds a read of each radio's aria-invalid to the radio harness. */
export class MealHarness extends RadioHarness {
  get invalidRadios(): string[] {
    return [...this.element.querySelectorAll('input[type="radio"]')].map(
      radio => radio.getAttribute('aria-invalid') ?? 'false',
    )
  }
}

export class RsvpHarness extends FormHarness {
  static formName = 'rsvp'
  @field(NameHarness) declare name: NameHarness
  @field(MealHarness) declare meal: MealHarness
}
