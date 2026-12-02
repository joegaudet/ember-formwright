import { Form } from '@ember-formwright/ember'
import { Actions } from '@ember-formwright/layouts'
import '@ember-formwright/layouts/layouts.css'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

const model = { title: 'Quarterly report' }

export const story = {
  name: 'Formwright/Add-ons/Layouts/Actions',
  props: createStoryProps({
    submitLabel: { type: 'string', label: 'Submit label', defaultValue: 'Save' },
    resetLabel: { type: 'string', label: 'Reset label', defaultValue: 'Cancel' },
    deleteLabel: { type: 'string', label: 'Delete label', defaultValue: 'Delete' },
  }),
  actions: createStoryActions({
    onSubmit: () => 'submitted',
    onDelete: () => 'deleted',
  }),
}

export const template = <template>
  <Form @model={{model}} @name="story" @onSubmit={{story.actions.onSubmit}} as |f|>
    <f.Field @for="title" @label="Title" />
    <Actions>
      <:left>
        <f.Submit>{{story.props.submitLabel}}</f.Submit>
        <f.Reset>{{story.props.resetLabel}}</f.Reset>
      </:left>
      <:right>
        <f.Button @onClick={{story.actions.onDelete}}>{{story.props.deleteLabel}}</f.Button>
      </:right>
    </Actions>
  </Form>
</template>
