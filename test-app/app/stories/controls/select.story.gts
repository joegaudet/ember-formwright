import { Form } from '@ember-formwright/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

/** One option for each line. */
const lines = (text: string) => text.split('\n').filter(line => line.trim())

/** Picking the blank option stores null. */
const model: { value: string | null } = { value: 'Pro' }

export const story = {
  name: 'Formwright/Controls/Select',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Plan' },
    hint: { type: 'string', label: 'Hint', defaultValue: '' },
    placeholder: { type: 'string', label: 'Placeholder', defaultValue: 'Choose a plan' },
    options: {
      type: 'string',
      label: 'Options',
      defaultValue: 'Free\nPro\nEnterprise',
      multiline: true,
      description: 'One option on each line.',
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
      @control="select"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @placeholder={{story.props.placeholder}}
      @options={{lines story.props.options}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
      @readonly={{story.props.readonly}}
    />
  </Form>
</template>
