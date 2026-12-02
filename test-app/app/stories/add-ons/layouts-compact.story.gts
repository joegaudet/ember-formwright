import { Form } from '@ember-formwright/ember'
import { Compact } from '@ember-formwright/layouts'
import '@ember-formwright/layouts/layouts.css'
import { createStoryProps } from '@jig-ts/ember'

const STATUSES = ['Open', 'Closed', 'Any']

const model: { query: string; status: string | null } = { query: '', status: 'Open' }

export const story = {
  name: 'Formwright/Add-ons/Layouts/Compact',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'Search' },
    placeholder: { type: 'string', label: 'Placeholder', defaultValue: 'Title or author' },
  }),
}

export const template = <template>
  <Form @model={{model}} @name="story" @layout={{Compact}} as |f|>
    <f.Field
      @for="query"
      @control="search"
      @label={{story.props.label}}
      @placeholder={{story.props.placeholder}}
    />
    <f.Field @for="status" @control="select" @label="Status" @options={{STATUSES}} />
  </Form>
</template>
