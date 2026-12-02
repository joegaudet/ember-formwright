import { Form } from '@ember-formwright/ember'
import { Horizontal } from '@ember-formwright/layouts'
import '@ember-formwright/layouts/layouts.css'
import { createStoryProps } from '@jig-ts/ember'

const ROLES = ['Admin', 'Editor', 'Viewer']

const model: { name: string; email: string; role: string | null } = {
  name: 'Ada Lovelace',
  email: '',
  role: 'Editor',
}

export const story = {
  name: 'Formwright/Add-ons/Layouts/Horizontal',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Name' },
    hint: { type: 'string', label: 'Hint', defaultValue: 'Where invites go' },
    required: { type: 'boolean', label: 'Required', defaultValue: true },
  }),
}

export const template = <template>
  <Form @model={{model}} @name="story" @layout={{Horizontal}} as |f|>
    <f.Field @for="name" @label={{story.props.label}} @required={{story.props.required}} />
    <f.Field @for="email" @control="email" @label="Email" @hint={{story.props.hint}} />
    <f.Field @for="role" @control="radio" @label="Role" @options={{ROLES}} />
  </Form>
</template>
