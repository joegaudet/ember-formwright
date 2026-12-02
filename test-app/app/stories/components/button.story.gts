import { Button } from '@ember-formwright/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

export const story = {
  name: 'Formwright/Components/Button',
  props: createStoryProps({
    text: { type: 'string', label: 'Text', defaultValue: 'Save' },
    kind: {
      type: 'select',
      label: 'Kind',
      defaultValue: 'button',
      options: ['button', 'submit', 'reset'],
    },
    disabled: { type: 'boolean', label: 'Disabled', defaultValue: false },
    busy: { type: 'boolean', label: 'Busy', defaultValue: false },
  }),
  actions: createStoryActions({
    onClick: () => 'clicked',
  }),
}

export const template = <template>
  <Button
    @text={{story.props.text}}
    @kind={{story.props.kind}}
    @disabled={{story.props.disabled}}
    @busy={{story.props.busy}}
    @onClick={{story.actions.onClick}}
  />
</template>
