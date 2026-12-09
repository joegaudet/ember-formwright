import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { Label, RadioGroup } from '@ember-joinery/ember'
import { Form } from '@ember-formwright/ember'

export class Shipment {
  @tracked carrier: string | null = 'Canada Post'
  @tracked tracking = 'CA123456789'
}

export const createModel = () => new Shipment()

type Mode = 'editable' | 'disabled' | 'readonly'
const MODES: Mode[] = ['editable', 'disabled', 'readonly']
const CARRIERS = ['Canada Post', 'UPS', 'DHL']

export default class ShipmentForm extends Component<{ Args: { model: Shipment } }> {
  @tracked mode: Mode = 'editable'

  setMode = (value: string) => (this.mode = MODES.find(mode => mode === value) ?? 'editable')
  is = (mode: Mode) => this.mode === mode

  <template>
    <fieldset class="mode-switch">
      <legend>Form mode</legend>
      <RadioGroup
        @value={{this.mode}}
        @onValueChange={{this.setMode}}
        @orientation="horizontal"
        aria-label="Form mode"
        as |g|
      >
        {{#each MODES as |mode|}}
          <Label>
            <g.Item @value={{mode}} data-test-mode={{mode}} />
            {{mode}}
          </Label>
        {{/each}}
      </RadioGroup>
    </fieldset>

    <Form
      @model={{@model}}
      @name="shipment"
      @disabled={{this.is "disabled"}}
      @readonly={{this.is "readonly"}}
      as |f|
    >
      <f.Field @for="carrier" @control="select" @label="Carrier" @options={{CARRIERS}} />
      <f.Field @for="tracking" @label="Tracking number" />
    </Form>
  </template>
}
