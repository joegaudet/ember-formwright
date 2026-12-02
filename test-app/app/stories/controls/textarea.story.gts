import { Form } from '@ember-formwright/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

const model = { value: '' }

export const story = {
  name: 'Formwright/Controls/Textarea',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Bio' },
    hint: { type: 'string', label: 'Hint', defaultValue: 'A few lines about you' },
    placeholder: { type: 'string', label: 'Placeholder', defaultValue: 'I write programs.' },
    maxLength: { type: 'number', label: 'Max length', defaultValue: 280, min: 1 },
    showCount: { type: 'boolean', label: 'Show count', defaultValue: true },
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
      @control="textarea"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @placeholder={{story.props.placeholder}}
      @maxLength={{story.props.maxLength}}
      @showCount={{story.props.showCount}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
      @readonly={{story.props.readonly}}
    />
  </Form>
</template>
