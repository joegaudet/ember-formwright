import { Form } from '@ember-formwright/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

const model = { value: '' }

export const story = {
  name: 'Formwright/Controls/Url',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Website' },
    hint: { type: 'string', label: 'Hint', defaultValue: '' },
    placeholder: { type: 'string', label: 'Placeholder', defaultValue: 'https://example.com' },
    maxLength: { type: 'number', label: 'Max length', defaultValue: 60, min: 1 },
    showCount: { type: 'boolean', label: 'Show count', defaultValue: false },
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
      @control="url"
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
