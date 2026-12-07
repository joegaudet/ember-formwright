import { module, test } from 'qunit'
import { setupRenderingTest } from 'test-app/tests/helpers'
import { click, fillIn, render } from '@ember/test-helpers'
import { SchemaForm, activeFields, fieldsOf, logicOf } from '@ember-formwright/json-schema'
import { SchemaFormHarness } from '@ember-formwright/test-support'

const address = {
  type: 'object',
  properties: {
    country: { enum: ['US', 'CA'] },
    zip: { type: 'string' },
  },
  if: { properties: { country: { const: 'US' } }, required: ['country'] },
  then: { required: ['zip'] },
  else: { properties: { postcode: { type: 'string', title: 'Postcode' } } },
}

const isRequired = (path: string) =>
  document.querySelector(`[data-test-fw-field="${path}"] .fw-required`) !== null

module('Integration | SchemaForm logic', function (hooks) {
  setupRenderingTest(hooks)

  test('if, then and else change the fields and the required marks as values change', async function (assert) {
    const model = { country: 'US', zip: '' }
    await render(<template><SchemaForm @schema={{address}} @model={{model}} /></template>)
    const ui = new SchemaFormHarness()

    assert.true(isRequired('zip'), 'then: zip is required for US')
    assert.dom('[data-test-fw-field="postcode"]').doesNotExist()

    await ui.field('country').select('CA')
    assert.false(isRequired('zip'), 'zip is not required for CA')
    assert.dom('[data-test-fw-field="postcode"]').exists('else: postcode shows')
  })

  test('dependentRequired and dependentSchemas follow the value of a property', async function (assert) {
    const schema = {
      type: 'object',
      properties: {
        creditCard: { type: 'string' },
        billingAddress: { type: 'string' },
        gift: { type: 'boolean' },
      },
      dependentRequired: { creditCard: ['billingAddress'] },
      dependentSchemas: { gift: { properties: { message: { type: 'string' } } } },
    }
    const model = {}
    await render(<template><SchemaForm @schema={{schema}} @model={{model}} /></template>)

    assert.false(isRequired('billingAddress'))
    assert.dom('[data-test-fw-field="message"]').doesNotExist()
    await fillIn('[data-test-fw-field="creditCard"] input', '4111')
    assert.true(isRequired('billingAddress'), 'a credit card needs a billing address')
    await click('[data-test-fw-field="gift"] input')
    assert.dom('[data-test-fw-field="message"]').exists('a gift shows the message field')
  })

  test('a oneOf with no discriminator gets a branch picker', async function (assert) {
    const schema = {
      type: 'object',
      properties: {
        payment: {
          title: 'Payment',
          oneOf: [
            {
              title: 'Card',
              type: 'object',
              required: ['number'],
              properties: { number: { type: 'string' }, expiry: { type: 'string' } },
            },
            {
              title: 'Bank transfer',
              type: 'object',
              required: ['iban'],
              properties: { iban: { type: 'string', minLength: 15 } },
            },
          ],
        },
      },
    }
    const model = { payment: { iban: 'DE89370400440532013000' } }
    await render(<template><SchemaForm @schema={{schema}} @model={{model}} /></template>)

    assert.dom('[data-test-fw-branch="payment"]').exists('a picker for payment')
    assert
      .dom('[data-test-fw-branch="payment"] input[type="radio"]:checked')
      .hasValue('1', 'the value matches the second branch, so the picker starts there')
    assert.dom('[data-test-fw-field="iban"]').exists()
    assert.dom('[data-test-fw-field="number"]').doesNotExist()

    await click('[data-test-fw-branch="payment"] input[type="radio"][value="0"]')
    assert.dom('[data-test-fw-field="number"]').exists('the card fields show')
    assert.dom('[data-test-fw-field="iban"]').doesNotExist()
  })

  test('a model with no value for an object or a choice gets one, with no render error', async function (assert) {
    const schema = {
      type: 'object',
      properties: {
        name: { type: 'string' },
        payment: {
          oneOf: [
            { title: 'Card', type: 'object', properties: { number: { type: 'string' } } },
            { title: 'Bank transfer', type: 'object', properties: { iban: { type: 'string' } } },
          ],
        },
        address: { type: 'object', properties: { city: { type: 'string' } } },
      },
    }
    const model: Record<string, unknown> = { name: 'Ada' }
    await render(<template><SchemaForm @schema={{schema}} @model={{model}} /></template>)

    assert.deepEqual(model['payment'], {})
    assert.deepEqual(model['address'], {})
    assert.dom('[data-test-fw-field="number"]').exists('the first branch renders')
    assert.dom('[data-test-fw-field="city"]').exists()
  })

  test('a oneOf with a const discriminator picks its branch from the value', async function (assert) {
    const schema = {
      type: 'object',
      properties: {
        payment: {
          oneOf: [
            {
              title: 'Card',
              type: 'object',
              properties: { kind: { const: 'card' }, number: { type: 'string' } },
            },
            {
              title: 'Bank transfer',
              type: 'object',
              properties: { kind: { const: 'bank' }, iban: { type: 'string' } },
            },
          ],
        },
      },
    }
    const model = { payment: { kind: 'card' } }
    await render(<template><SchemaForm @schema={{schema}} @model={{model}} /></template>)
    const ui = new SchemaFormHarness()

    assert.dom('[data-test-fw-branch]').doesNotExist('no picker: the kind field picks the branch')
    assert.dom('[data-test-fw-field="number"]').exists()
    await ui.field('payment.kind').select('bank')
    assert.dom('[data-test-fw-field="iban"]').exists()
    assert.dom('[data-test-fw-field="number"]').doesNotExist()
  })

  test('x-formwright.rule hides, shows, enables and disables a field', async function (assert) {
    const schema = {
      type: 'object',
      properties: {
        plan: { enum: ['starter', 'team'] },
        seats: {
          type: 'integer',
          'x-formwright': {
            rule: { effect: 'hide', when: { path: 'plan', schema: { const: 'starter' } } },
          },
        },
        notes: {
          type: 'string',
          'x-formwright': {
            rule: { effect: 'disable', when: { path: 'plan', schema: { const: 'starter' } } },
          },
        },
      },
    }
    const model = { plan: 'starter' }
    await render(<template><SchemaForm @schema={{schema}} @model={{model}} /></template>)
    const ui = new SchemaFormHarness()

    assert.dom('[data-test-fw-field="seats"]').doesNotExist()
    assert
      .dom('[data-test-fw-field="notes"] textarea, [data-test-fw-field="notes"] input')
      .isDisabled()
    await ui.field('plan').select('team')
    assert.dom('[data-test-fw-field="seats"]').exists()
    assert
      .dom('[data-test-fw-field="notes"] textarea, [data-test-fw-field="notes"] input')
      .isNotDisabled()
  })

  test('the logic of 100 fields and 20 conditions runs in 16 ms or less', function (assert) {
    const properties: Record<string, object> = {}
    const allOf: object[] = []
    for (let i = 0; i < 100; i++) properties[`f${i}`] = { type: 'string' }
    for (let i = 0; i < 20; i++) {
      allOf.push({
        if: { properties: { [`f${i}`]: { const: 'x' } } },
        then: { required: [`f${i + 50}`] },
      })
    }
    const schema = { type: 'object', properties, allOf }
    const fields = fieldsOf(schema)
    const logic = logicOf(schema)
    const value = Object.fromEntries(Object.keys(properties).map((k, i) => [k, i % 2 ? 'x' : 'y']))
    activeFields(fields, logic, value, value)
    const start = performance.now()
    for (let run = 0; run < 10; run++) activeFields(fields, logic, value, value)
    const each = (performance.now() - start) / 10
    assert.true(each <= 16, `${each.toFixed(2)} ms for each run`)
  })
})
