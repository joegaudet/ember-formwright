import { Errors } from '@ember-formwright/ember'
import { createStoryProps } from '@jig-ts/ember'

/** One error for each line. */
const lines = (text: string) => text.split('\n').filter(line => line.trim())

export const story = {
  name: 'Formwright/Components/Errors',
  props: createStoryProps({
    errors: {
      type: 'string',
      label: 'Errors',
      defaultValue: 'Name is required\nEmail must contain an @',
      multiline: true,
      description: 'One error on each line. Empty shows nothing.',
    },
  }),
}

export const template = <template><Errors @errors={{lines story.props.errors}} /></template>
