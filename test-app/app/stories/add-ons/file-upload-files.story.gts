import { Form } from '@ember-formwright/ember'
import { registerFileUploadControls } from '@ember-formwright/file-upload'
import '@ember-formwright/file-upload/theme.css'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

registerFileUploadControls()

const sample = (name: string, bytes: number, type: string) =>
  new File([new Uint8Array(bytes)], name, { type })

/** `files` stores an array of Files. No upload: nothing leaves the page. */
const model: { value: File[] } = {
  value: [
    sample('analytical-engine.png', 1_240_000, 'image/png'),
    sample('note-g.pdf', 96_400, 'application/pdf'),
  ],
}

export const story = {
  name: 'Formwright/Add-ons/File Upload/Files',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Work samples' },
    hint: { type: 'string', label: 'Hint', defaultValue: '' },
    accept: { type: 'string', label: 'Accept', defaultValue: 'image/*,.pdf' },
    prompt: { type: 'string', label: 'Prompt', defaultValue: 'Choose files' },
    required: { type: 'boolean', label: 'Required', defaultValue: false },
    disabled: { type: 'boolean', label: 'Disabled', defaultValue: false },
    readonly: { type: 'boolean', label: 'Read-only', defaultValue: false },
  }),
  actions: createStoryActions({
    onChange: (_path: unknown, value: unknown) =>
      `${Array.isArray(value) ? value.length : 0} files chosen`,
  }),
}

export const template = <template>
  <Form @model={{model}} @name="story" @onChange={{story.actions.onChange}} as |f|>
    <f.Field
      @for="value"
      @control="files"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
      @readonly={{story.props.readonly}}
      as |field|
    >
      <field.Control @accept={{story.props.accept}} @prompt={{story.props.prompt}} />
    </f.Field>
  </Form>
</template>
