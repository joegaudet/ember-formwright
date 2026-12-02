import { Form } from '@ember-formwright/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

const model = { value: '2026-12-01' }

export const story = {
  name: 'Formwright/Controls/Date',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Due date' },
    hint: { type: 'string', label: 'Hint', defaultValue: '' },
    min: { type: 'date', label: 'Earliest', defaultValue: '2026-01-01' },
    max: { type: 'date', label: 'Latest', defaultValue: '2026-12-31' },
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
      @control="date"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @min={{story.props.min}}
      @max={{story.props.max}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
      @readonly={{story.props.readonly}}
    />
  </Form>
</template>
