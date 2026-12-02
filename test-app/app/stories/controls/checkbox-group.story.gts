import { Form } from '@ember-formwright/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

/** One option for each line. */
const lines = (text: string) => text.split('\n').filter(line => line.trim())

const model: { value: string[] } = { value: ['Email'] }

export const story = {
  name: 'Formwright/Controls/Checkbox Group',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Notify me by' },
    hint: { type: 'string', label: 'Hint', defaultValue: '' },
    options: {
      type: 'string',
      label: 'Options',
      defaultValue: 'Email\nSMS\nPush',
      multiline: true,
      description: 'One option on each line.',
    },
    max: {
      type: 'number',
      label: 'Max',
      defaultValue: 2,
      min: 1,
      description: 'The most options that can be checked.',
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
      @control="checkbox-group"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @options={{lines story.props.options}}
      @max={{story.props.max}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
      @readonly={{story.props.readonly}}
    />
  </Form>
</template>
