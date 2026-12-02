import { Form } from '@ember-formwright/ember'
import { registerPhoneControl } from '@ember-formwright/maskito/phone'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

registerPhoneControl()

/** Stored in E.164 form, shown formatted. */
const model: { value: string | null } = { value: '+12125550123' }

export const story = {
  name: 'Formwright/Add-ons/Maskito/Phone',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Phone' },
    hint: { type: 'string', label: 'Hint', defaultValue: '' },
    placeholder: { type: 'string', label: 'Placeholder', defaultValue: '' },
    country: {
      type: 'select',
      label: 'Country',
      defaultValue: 'US',
      options: ['US', 'GB', 'FR', 'DE', 'JP'],
    },
    strict: {
      type: 'boolean',
      label: 'Strict',
      defaultValue: true,
      description: 'Only numbers of the country. Off: any number that starts with +.',
    },
    national: { type: 'boolean', label: 'National format', defaultValue: false },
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
      @control="phone"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @placeholder={{story.props.placeholder}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
      @readonly={{story.props.readonly}}
      as |field|
    >
      <field.Control
        @country={{story.props.country}}
        @strict={{story.props.strict}}
        @national={{story.props.national}}
      />
    </f.Field>
  </Form>
</template>
