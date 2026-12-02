import { Form } from '@ember-formwright/ember'
import { registerMaskedControl } from '@ember-formwright/maskito'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

registerMaskedControl()

const MASKS = {
  phone: {
    mask: ['(', /\d/, /\d/, /\d/, ')', ' ', /\d/, /\d/, /\d/, '-', /\d/, /\d/, /\d/, /\d/],
  },
  postal: { mask: [/[A-Za-z]/, /\d/, /[A-Za-z]/, ' ', /\d/, /[A-Za-z]/, /\d/] },
}

const maskFor = (name: string) => (name === 'postal' ? MASKS.postal : MASKS.phone)

const model = { value: '' }

export const story = {
  name: 'Formwright/Add-ons/Maskito/Masked',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Phone' },
    hint: { type: 'string', label: 'Hint', defaultValue: '' },
    placeholder: { type: 'string', label: 'Placeholder', defaultValue: '(555) 555-5555' },
    mask: { type: 'select', label: 'Mask', defaultValue: 'phone', options: ['phone', 'postal'] },
    required: { type: 'boolean', label: 'Required', defaultValue: false },
    disabled: { type: 'boolean', label: 'Disabled', defaultValue: false },
    readonly: { type: 'boolean', label: 'Read-only', defaultValue: false },
  }),
  actions: createStoryActions({
    onChange: (_path: unknown, value: unknown) => `changed to ${JSON.stringify(value)}`,
  }),
}

export const template = <template>
  <Form @model={{model}} @name="story" @onChange={{story.actions.onChange}} as |f|>
    <f.Field
      @for="value"
      @control="masked"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @placeholder={{story.props.placeholder}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
      @readonly={{story.props.readonly}}
      as |field|
    >
      <field.Control @mask={{maskFor story.props.mask}} />
    </f.Field>
  </Form>
</template>
