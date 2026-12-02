import { Form, pojoAdapter, type ModelAdapter } from '@ember-formwright/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

const model = { name: '' }

/** Shows the Error prop as a server error on the field, so the Errors part renders too. */
const adapter: ModelAdapter<typeof model> = {
  ...pojoAdapter,
  errorsFor: (_model, path) => (path === 'name' && story.props.error ? [story.props.error] : []),
}

export const story = {
  name: 'Formwright/Components/Field',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Name' },
    hint: { type: 'string', label: 'Hint', defaultValue: 'As it is on your passport' },
    placeholder: { type: 'string', label: 'Placeholder', defaultValue: 'Ada Lovelace' },
    error: { type: 'string', label: 'Error', defaultValue: '' },
    required: { type: 'boolean', label: 'Required', defaultValue: true },
    disabled: { type: 'boolean', label: 'Disabled', defaultValue: false },
    readonly: { type: 'boolean', label: 'Read-only', defaultValue: false },
  }),
  actions: createStoryActions({
    onChange: (_path: unknown, value: unknown) => `changed to ${JSON.stringify(value)}`,
  }),
}

export const template = <template>
  <Form
    @model={{model}}
    @name="story"
    @adapter={{adapter}}
    @onChange={{story.actions.onChange}}
    as |f|
  >
    <f.Field
      @for="name"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @placeholder={{story.props.placeholder}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
      @readonly={{story.props.readonly}}
    />
  </Form>
</template>
