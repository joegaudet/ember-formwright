import { Form } from '@ember-formwright/ember'
import { registerPowerSelectControls } from '@ember-formwright/power-select'
import 'ember-basic-dropdown/styles'
import 'ember-power-select/styles'
import '@ember-formwright/power-select/theme.css'
import BasicDropdownWormhole from 'ember-basic-dropdown/components/basic-dropdown-wormhole'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

registerPowerSelectControls()

interface User {
  id: number
  name: string
}

const USERS: User[] = [
  { id: 1, name: 'Ada Lovelace' },
  { id: 2, name: 'Grace Hopper' },
  { id: 3, name: 'Alan Turing' },
  { id: 4, name: 'Katherine Johnson' },
]

const model: { value: User | null } = { value: null }

export const story = {
  name: 'Formwright/Add-ons/Power Select/Power Select',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Owner' },
    hint: { type: 'string', label: 'Hint', defaultValue: '' },
    placeholder: { type: 'string', label: 'Placeholder', defaultValue: 'Assign someone' },
    searchEnabled: { type: 'boolean', label: 'Search', defaultValue: true },
    allowClear: { type: 'boolean', label: 'Allow clear', defaultValue: true },
    required: { type: 'boolean', label: 'Required', defaultValue: false },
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
      @control="power-select"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @placeholder={{story.props.placeholder}}
      @options={{USERS}}
      @optionLabel="name"
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
      as |field|
    >
      <field.Control
        @searchEnabled={{story.props.searchEnabled}}
        @allowClear={{story.props.allowClear}}
      />
    </f.Field>
  </Form>
  <BasicDropdownWormhole />
</template>
