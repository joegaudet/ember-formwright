import { Form } from '@ember-formwright/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

const model = { value: '2026-12-01T09:30' }

export const story = {
  name: 'Formwright/Controls/Datetime',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Starts at' },
    hint: { type: 'string', label: 'Hint', defaultValue: '' },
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
      @control="datetime"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
      @readonly={{story.props.readonly}}
    />
  </Form>
</template>
