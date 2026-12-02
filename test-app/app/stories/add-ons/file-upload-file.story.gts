import { Form } from '@ember-formwright/ember'
import { registerFileUploadControls } from '@ember-formwright/file-upload'
import '@ember-formwright/file-upload/theme.css'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

registerFileUploadControls()

/** `file` stores one File, or null. No upload: nothing leaves the page. */
const model: { value: File | null } = {
  value: new File([new Uint8Array(184_320)], 'ada-lovelace-cv.pdf', { type: 'application/pdf' }),
}

export const story = {
  name: 'Formwright/Add-ons/File Upload/File',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Résumé' },
    hint: { type: 'string', label: 'Hint', defaultValue: 'A PDF, up to 5 MB' },
    accept: { type: 'string', label: 'Accept', defaultValue: '.pdf' },
    prompt: { type: 'string', label: 'Prompt', defaultValue: 'Choose a file' },
    required: { type: 'boolean', label: 'Required', defaultValue: false },
    disabled: { type: 'boolean', label: 'Disabled', defaultValue: false },
    readonly: { type: 'boolean', label: 'Read-only', defaultValue: false },
  }),
  actions: createStoryActions({
    onChange: (_path: unknown, value: unknown) =>
      value instanceof File ? `chose ${value.name}` : 'removed the file',
  }),
}

export const template = <template>
  <Form @model={{model}} @name="story" @onChange={{story.actions.onChange}} as |f|>
    <f.Field
      @for="value"
      @control="file"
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
