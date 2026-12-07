import { fillIn } from '@ember/test-helpers'
import { FormHarness, FieldHarness, field } from '@ember-formwright/test-support'

export class PriceRangeHarness extends FieldHarness {
  get value() {
    const read = (selector: string) =>
      Number(this.element.querySelector<HTMLInputElement>(selector)!.value)
    return { min: read('[data-test-range-min]'), max: read('[data-test-range-max]') }
  }

  async setRange(min: number, max: number): Promise<void> {
    await fillIn(this.element.querySelector('[data-test-range-min]')!, String(min))
    await fillIn(this.element.querySelector('[data-test-range-max]')!, String(max))
  }
}

export class SearchHarness extends FormHarness {
  static formName = 'search'
  @field(PriceRangeHarness) declare price: PriceRangeHarness
}
