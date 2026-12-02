import { Form } from '@ember-formwright/ember'
import {
  registerPowerCalendarControls,
  type DateRangeValue,
} from '@ember-formwright/power-calendar'
import 'ember-basic-dropdown/styles'
import '@ember-formwright/power-calendar/theme.css'
import BasicDropdownWormhole from 'ember-basic-dropdown/components/basic-dropdown-wormhole'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

registerPowerCalendarControls()

/** A date-range stores { start, end } once both ends are chosen. */
const model: { value: DateRangeValue<string> | null } = {
  value: { start: '2026-11-12', end: '2026-11-16' },
}

export const story = {
  name: 'Formwright/Add-ons/Power Calendar/Date Range',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Stay' },
    hint: { type: 'string', label: 'Hint', defaultValue: 'Click the first night, then the last' },
    placeholder: { type: 'string', label: 'Placeholder', defaultValue: 'Check-in – check-out' },
    locale: {
      type: 'select',
      label: 'Locale',
      defaultValue: 'en-US',
      options: ['en-US', 'en-GB', 'de-DE', 'fr-FR', 'ja-JP'],
    },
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
      @control="date-range"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @placeholder={{story.props.placeholder}}
      @locale={{story.props.locale}}
      @required={{story.props.required}}
      @disabled={{story.props.disabled}}
    />
  </Form>
  <BasicDropdownWormhole />
</template>
