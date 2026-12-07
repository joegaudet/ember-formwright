import type { TOC } from '@ember/component/template-only'
import { SchemaForm, type FieldHints, type SchemaModel } from '@ember-formwright/json-schema'

/** Hints in the schema, under `x-formwright`. Validators ignore unknown keywords. */
export const profile = {
  type: 'object',
  required: ['handle'],
  properties: {
    handle: {
      type: 'string',
      pattern: '^[a-z0-9-]+$',
      'x-formwright': {
        label: 'Handle',
        hint: 'Lowercase letters, digits and dashes.',
        order: 1,
      },
    },
    bio: { type: 'string', 'x-formwright': { multiline: true, order: 3 } },
    color: { type: 'string', 'x-formwright': { order: 2 } },
    internalId: { type: 'string' },
  },
}

/** Hints by path, from the app: they win over the schema. */
const hints: FieldHints = {
  internalId: { hidden: true },
  bio: { placeholder: 'A line or two about you' },
}

export const createModel = (): SchemaModel => ({ handle: '', color: '#3366ff' })

const ProfileForm: TOC<{ Args: { model: SchemaModel } }> = <template>
  <SchemaForm @schema={{profile}} @hints={{hints}} @model={{@model}} @name="profile" as |s|>
    {{! A block field replaces the generated field at its path, in the same place. }}
    <s.Field @for="color" @control="color" @label="Favorite color" />
  </SchemaForm>
</template>

export default ProfileForm
