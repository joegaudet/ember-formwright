import { Form } from '@ember-formwright/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

/** Emptying a currency input stores null. */
const model: { value: number | null } = { value: 1250.5 }

export const story = {
  name: 'Formwright/Controls/Currency',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Monthly budget' },
    hint: { type: 'string', label: 'Hint', defaultValue: '' },
    placeholder: { type: 'string', label: 'Placeholder', defaultValue: '' },
    currency: {
      type: 'select',
      label: 'Currency',
      defaultValue: 'USD',
      options: ['USD', 'EUR', 'GBP', 'JPY'],
    },
    locale: {
      type: 'select',
      label: 'Locale',
      defaultValue: 'en-US',
      options: ['en-US', 'en-IE', 'de-DE', 'fr-FR', 'ja-JP'],
    },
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
      @control="currency"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @placeholder={{story.props.placeholder}}
      @currency={{story.props.currency}}
      @locale={{story.props.locale}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
      @readonly={{story.props.readonly}}
    />
  </Form>
</template>
