import { Form } from '@ember-formwright/ember'
import { registerTiptapControl } from '@ember-formwright/tiptap'
import '@ember-formwright/tiptap/theme.css'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

registerTiptapControl()

/** Stores HTML. */
const model: { value: string | null } = {
  value:
    '<h2>What is new</h2>' +
    '<p>Four new controls, each in its <strong>own package</strong>, so you install only ' +
    'what you <em>use</em>.</p>',
}

export const story = {
  name: 'Formwright/Add-ons/Tiptap/Rich Text',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Body' },
    hint: {
      type: 'string',
      label: 'Hint',
      defaultValue: 'Markdown shortcuts work too: ## for a heading, - for a list',
    },
    placeholder: { type: 'string', label: 'Placeholder', defaultValue: 'Write something' },
    toolbar: { type: 'boolean', label: 'Toolbar', defaultValue: true },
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
      @control="rich-text"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @placeholder={{story.props.placeholder}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
      @readonly={{story.props.readonly}}
      as |field|
    >
      {{#if story.props.toolbar}}
        <field.Control />
      {{else}}
        <field.Control @toolbar={{false}} />
      {{/if}}
    </f.Field>
  </Form>
</template>
