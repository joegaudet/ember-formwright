import { Form } from '@ember-formwright/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

/** Emptying a number input stores null. */
const model: { value: number | null } = { value: 3 }

export const story = {
  name: 'Formwright/Controls/Number',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Seats' },
    hint: { type: 'string', label: 'Hint', defaultValue: '' },
    placeholder: { type: 'string', label: 'Placeholder', defaultValue: '1' },
    min: { type: 'number', label: 'Min', defaultValue: 1 },
    max: { type: 'number', label: 'Max', defaultValue: 50 },
    step: { type: 'number', label: 'Step', defaultValue: 1, min: 1 },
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
      @control="number"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @placeholder={{story.props.placeholder}}
      @min={{story.props.min}}
      @max={{story.props.max}}
      @step={{story.props.step}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
      @readonly={{story.props.readonly}}
    />
  </Form>
</template>
