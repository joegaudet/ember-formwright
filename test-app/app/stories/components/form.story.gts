import { Form } from '@ember-formwright/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

const model = { name: 'Ada Lovelace', email: 'ada@example.com' }

export const story = {
  name: 'Formwright/Components/Form',
  props: createStoryProps({
    submitLabel: { type: 'string', label: 'Submit label', defaultValue: 'Save' },
    required: { type: 'boolean', label: 'Name is required', defaultValue: true },
    disabled: { type: 'boolean', label: 'Disabled', defaultValue: false },
    readonly: { type: 'boolean', label: 'Read-only', defaultValue: false },
    inline: {
      type: 'boolean',
      label: 'Inline',
      defaultValue: false,
      description: 'Fields show their value and switch to the control when clicked.',
    },
    requireConfirm: {
      type: 'boolean',
      label: 'Require confirm',
      defaultValue: false,
      description: 'Changes wait for an explicit apply or cancel.',
    },
  }),
  actions: createStoryActions({
    onSubmit: () => 'submitted',
    onChange: (path: unknown, value: unknown) => `${String(path)} = ${JSON.stringify(value)}`,
    didReset: () => 'reset',
  }),
}

export const template = <template>
  <Form
    @model={{model}}
    @name="story"
    @disabled={{story.props.disabled}}
    @readonly={{story.props.readonly}}
    @inline={{story.props.inline}}
    @requireConfirm={{story.props.requireConfirm}}
    @onSubmit={{story.actions.onSubmit}}
    @onChange={{story.actions.onChange}}
    @didReset={{story.actions.didReset}}
    as |f|
  >
    <f.Field @for="name" @label="Name" @required={{story.props.required}} />
    <f.Field @for="email" @control="email" @label="Email" />
    <f.Submit>{{story.props.submitLabel}}</f.Submit>
    <f.Reset />
  </Form>
</template>
