import { SchemaForm, type FieldHints } from '@ember-formwright/json-schema'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

const signup = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  title: 'Sign up',
  type: 'object',
  required: ['name', 'email', 'plan'],
  properties: {
    name: { type: 'string', minLength: 2 },
    email: { type: 'string', format: 'email' },
    plan: { enum: ['starter', 'team', 'enterprise'] },
    active: { type: 'boolean', default: true },
    startsOn: { type: 'string', format: 'date', 'x-formwright': { label: 'Start date' } },
    notes: { type: 'string', maxLength: 500 },
    address: { $ref: '#/$defs/Address' },
    contacts: { type: 'array', items: { $ref: '#/$defs/Contact' } },
  },
  $defs: {
    Address: {
      type: 'object',
      properties: { street: { type: 'string' }, city: { type: 'string' } },
    },
    Contact: {
      type: 'object',
      required: ['name'],
      properties: { name: { type: 'string' }, phone: { type: 'string' } },
    },
  },
}

export const story = {
  name: 'Formwright/Schema forms/SchemaForm',
  props: createStoryProps({
    hideNotes: {
      type: 'boolean',
      label: 'Hide notes',
      defaultValue: false,
      description: 'A hint by path: { notes: { hidden: true } }.',
    },
    submitText: { type: 'string', label: 'Submit text', defaultValue: 'Sign up' },
  }),
  actions: createStoryActions({
    onSubmit: (model: unknown) => `submitted ${JSON.stringify(model)}`,
  }),
}

const hidden: FieldHints = { notes: { hidden: true } }
const none: FieldHints = {}
const hintsFor = (hide: boolean): FieldHints => (hide ? hidden : none)

export const template = <template>
  <SchemaForm
    @schema={{signup}}
    @hints={{hintsFor story.props.hideNotes}}
    @submitText={{story.props.submitText}}
    @onSubmit={{story.actions.onSubmit}}
  />
</template>
