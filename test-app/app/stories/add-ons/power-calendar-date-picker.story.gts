import { Form } from '@ember-formwright/ember'
import { registerPowerCalendarControls } from '@ember-formwright/power-calendar'
import 'ember-basic-dropdown/styles'
import '@ember-formwright/power-calendar/theme.css'
import BasicDropdownWormhole from 'ember-basic-dropdown/components/basic-dropdown-wormhole'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

registerPowerCalendarControls()

/** An ISO date string: what a date-picker stores. */
const model: { value: string | null } = { value: '2026-11-12' }

export const story = {
  name: 'Formwright/Add-ons/Power Calendar/Date Picker',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Check-in' },
    hint: { type: 'string', label: 'Hint', defaultValue: '' },
    placeholder: { type: 'string', label: 'Placeholder', defaultValue: 'Pick a day' },
    locale: {
      type: 'select',
      label: 'Locale',
      defaultValue: 'en-US',
      options: ['en-US', 'en-GB', 'de-DE', 'fr-FR', 'ja-JP'],
    },
    min: { type: 'date', label: 'Earliest', defaultValue: '2026-01-01' },
    max: { type: 'date', label: 'Latest', defaultValue: '2027-12-31' },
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
      @control="date-picker"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @placeholder={{story.props.placeholder}}
      @locale={{story.props.locale}}
      @min={{story.props.min}}
      @max={{story.props.max}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
    />
  </Form>
  <BasicDropdownWormhole />
</template>
