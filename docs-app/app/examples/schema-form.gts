import type { TOC } from '@ember/component/template-only'
import { SchemaForm, type SchemaModel } from '@ember-formwright/json-schema'

/** A JSON Schema, as your API or Millwork gives it. */
export const signup = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: ['name', 'email', 'plan'],
  properties: {
    name: { type: 'string', minLength: 2 },
    email: { type: 'string', format: 'email' },
    plan: { enum: ['starter', 'team', 'enterprise'] },
    active: { type: 'boolean', default: true },
    startsOn: { type: 'string', format: 'date' },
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

export const createModel = (): SchemaModel => ({ name: '', email: '', active: true })

const SignupForm: TOC<{ Args: { model: SchemaModel } }> = <template>
  <SchemaForm @schema={{signup}} @model={{@model}} @name="signup" @submitText="Sign up" />
</template>

export default SignupForm
