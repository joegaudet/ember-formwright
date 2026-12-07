import { SchemaForm } from '@ember-formwright/json-schema'
import { createStoryActions } from '@jig-ts/ember'

/** Branches, a branch picker, dependents and a rule, in one checkout form. */
const checkout = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  type: 'object',
  required: ['country'],
  properties: {
    country: { enum: ['US', 'CA'], 'x-formwright': { label: 'Country' } },
    zip: { type: 'string', title: 'ZIP code' },
    plan: { enum: ['starter', 'team'] },
    seats: {
      type: 'integer',
      minimum: 1,
      'x-formwright': {
        rule: { effect: 'hide', when: { path: 'plan', schema: { const: 'starter' } } },
      },
    },
    gift: { type: 'boolean', title: 'This is a gift' },
    payment: {
      title: 'Payment',
      oneOf: [
        {
          title: 'Card',
          type: 'object',
          required: ['number'],
          properties: { number: { type: 'string', minLength: 12 }, expiry: { type: 'string' } },
        },
        {
          title: 'Bank transfer',
          type: 'object',
          required: ['iban'],
          properties: { iban: { type: 'string', minLength: 15, title: 'IBAN' } },
        },
      ],
    },
  },
  if: { properties: { country: { const: 'US' } }, required: ['country'] },
  then: { required: ['zip'] },
  else: { properties: { postcode: { type: 'string', title: 'Postcode' } } },
  dependentSchemas: {
    gift: { properties: { message: { type: 'string', title: 'Gift message' } } },
  },
}

export const story = {
  name: 'Formwright/Schema forms/Logic',
  actions: createStoryActions({
    onSubmit: (model: unknown) => `submitted ${JSON.stringify(model)}`,
  }),
}

const model = { country: 'US', plan: 'starter' }

export const template = <template>
  <SchemaForm
    @schema={{checkout}}
    @model={{model}}
    @submitText="Pay"
    @onSubmit={{story.actions.onSubmit}}
  />
</template>
