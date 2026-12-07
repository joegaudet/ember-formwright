import type { TOC } from '@ember/component/template-only'
import { SchemaForm, type SchemaModel } from '@ember-formwright/json-schema'

export const checkout = {
  type: 'object',
  required: ['country'],
  properties: {
    country: { enum: ['US', 'CA'] },
    zip: { type: 'string', title: 'ZIP code' },
    plan: { enum: ['starter', 'team'] },
    seats: {
      type: 'integer',
      minimum: 1,
      // A rule: hide seats while the plan is starter.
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
          properties: { number: { type: 'string', minLength: 12 } },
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
  // US addresses need a ZIP code. Other countries get a postcode field.
  if: { properties: { country: { const: 'US' } }, required: ['country'] },
  then: { required: ['zip'] },
  else: { properties: { postcode: { type: 'string', title: 'Postcode' } } },
  // A gift shows a message field.
  dependentSchemas: {
    gift: { properties: { message: { type: 'string', title: 'Gift message' } } },
  },
}

export const createModel = (): SchemaModel => ({ country: 'US', plan: 'starter' })

const CheckoutForm: TOC<{ Args: { model: SchemaModel } }> = <template>
  <SchemaForm @schema={{checkout}} @model={{@model}} @name="checkout" @submitText="Pay" />
</template>

export default CheckoutForm
