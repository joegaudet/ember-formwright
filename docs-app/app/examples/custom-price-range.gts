import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { Input } from '@ember-joinery/ember'
import type { TOC } from '@ember/component/template-only'
import { Form, type ControlSignature } from '@ember-formwright/ember'

interface Range {
  min: number
  max: number
}

/**
 * One field can edit a whole object: this control binds to `{ min, max }`.
 * (ember-foxy-forms called these composite fields.)
 */
export class PriceRange extends Component<ControlSignature<Range>> {
  get range(): Range {
    return this.args.value ?? { min: 0, max: 0 }
  }

  get min(): string {
    return String(this.range.min)
  }

  get max(): string {
    return String(this.range.max)
  }

  setMin = (value: string) => this.args.onChange({ ...this.range, min: Number(value) })
  setMax = (value: string) => this.args.onChange({ ...this.range, max: Number(value) })

  <template>
    <div class="price-range" data-test-fw-control={{@type}}>
      <Input
        id={{@id}}
        type="number"
        aria-label="Minimum"
        @value={{this.min}}
        @onValueChange={{this.setMin}}
        disabled={{@disabled}}
        data-test-range-min
      />
      <span aria-hidden="true">to</span>
      <Input
        type="number"
        aria-label="Maximum"
        @value={{this.max}}
        @onValueChange={{this.setMax}}
        disabled={{@disabled}}
        data-test-range-max
      />
    </div>

    <style>
      .price-range {
        display: flex;
        align-items: center;
        gap: 0.6rem;
      }
      .price-range input {
        width: 7rem;
        flex: none;
      }
    </style>
  </template>
}

export class Search {
  @tracked price: Range = { min: 100, max: 400 }
}

export const createModel = () => new Search()

const SearchForm: TOC<{ Args: { model: Search } }> = <template>
  <Form @model={{@model}} @name="search" as |f|>
    <f.Field @for="price" @control={{PriceRange}} @label="Price per night" @hint="In euros." />
  </Form>
</template>

export default SearchForm
