import { Form } from '@ember-formwright/ember'
import { registerPowerSelectControls } from '@ember-formwright/power-select'
import 'ember-basic-dropdown/styles'
import 'ember-power-select/styles'
import '@ember-formwright/power-select/theme.css'
import BasicDropdownWormhole from 'ember-basic-dropdown/components/basic-dropdown-wormhole'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

registerPowerSelectControls()

const USERS = [
  { id: 1, name: 'Ada Lovelace' },
  { id: 2, name: 'Grace Hopper' },
  { id: 3, name: 'Alan Turing' },
  { id: 4, name: 'Katherine Johnson' },
]

/** With @storeKey, the field stores the ids of the chosen users. */
const model: { value: number[] } = { value: [2] }

export const story = {
  name: 'Formwright/Add-ons/Power Select/Power Select Multiple',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Watchers' },
    hint: { type: 'string', label: 'Hint', defaultValue: 'Searchable; stores their ids' },
    placeholder: { type: 'string', label: 'Placeholder', defaultValue: 'Add watchers' },
    searchEnabled: { type: 'boolean', label: 'Search', defaultValue: true },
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
      @control="power-select-multiple"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @placeholder={{story.props.placeholder}}
      @options={{USERS}}
      @optionLabel="name"
      @storeKey={{true}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
      as |field|
    >
      <field.Control @searchEnabled={{story.props.searchEnabled}} />
    </f.Field>
  </Form>
  <BasicDropdownWormhole />
</template>
