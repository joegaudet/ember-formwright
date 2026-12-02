import { Form } from '@ember-formwright/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

const model = { value: 40 }

export const story = {
  name: 'Formwright/Controls/Range',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Volume' },
    hint: { type: 'string', label: 'Hint', defaultValue: '' },
    min: { type: 'number', label: 'Min', defaultValue: 0 },
    max: { type: 'number', label: 'Max', defaultValue: 100 },
    step: { type: 'number', label: 'Step', defaultValue: 5, min: 1 },
    disabled: { type: 'boolean', label: 'Disabled', defaultValue: false },
  }),
  actions: createStoryActions({
    onChange: (_path: unknown, value: unknown) => `changed to ${JSON.stringify(value)}`,
  }),
}

export const template = <template>
  <Form @model={{model}} @name="story" @onChange={{story.actions.onChange}} as |f|>
    <f.Field
      @for="value"
      @control="range"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @min={{story.props.min}}
      @max={{story.props.max}}
      @step={{story.props.step}}
      @disabled={{story.props.disabled}}
    />
  </Form>
</template>
