import { findAll } from '@ember/test-helpers'
import { FormHarness, InputHarness, field, form } from '@ember-formwright/test-support'

export class WarehouseHarness extends FormHarness {
  @field(InputHarness) declare city: InputHarness
}

export class ProductHarness extends FormHarness {
  static formName = 'product'
  @field(InputHarness) declare name: InputHarness
  @form(WarehouseHarness) declare warehouse: WarehouseHarness

  /** The example's list of saves, in order. */
  get saveLog(): string[] {
    return findAll('.hook-log li').map(li => li.textContent!.trim())
  }
}
