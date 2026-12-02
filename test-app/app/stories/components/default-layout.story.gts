import { DefaultLayout, Form } from '@ember-formwright/ember'
import { createStoryProps } from '@jig-ts/ember'

const ROLES = ['Admin', 'Editor', 'Viewer']

const model: { name: string; role: string | null } = { name: 'Ada Lovelace', role: 'Editor' }

export const story = {
  name: 'Formwright/Components/Default Layout',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Name' },
    hint: { type: 'string', label: 'Hint', defaultValue: 'Label, hint, control, then errors' },
    required: { type: 'boolean', label: 'Required', defaultValue: false },
  }),
}

export const template = <template>
  <Form @model={{model}} @name="story" @layout={{DefaultLayout}} as |f|>
    <f.Field
      @for="name"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @required={{story.props.required}}
    />
    <f.Field
      @for="role"
      @control="radio"
      @label="Role"
      @hint="A group control renders in a fieldset"
      @options={{ROLES}}
    />
  </Form>
</template>
