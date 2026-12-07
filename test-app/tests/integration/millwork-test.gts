import { module, test } from 'qunit'
import { setupRenderingTest } from 'test-app/tests/helpers'
import { render } from '@ember/test-helpers'
import { Form } from '@ember-formwright/ember'
import { FormHarness, InputHarness, field, form, testElement } from '@ember-formwright/test-support'
import { millworkAdapter } from '@ember-formwright/millwork'
import type { ShapeArray } from '@millwork-ts/core'
import { Shape, Value, field as mw, rawOf, shapeSchema } from '@millwork-ts/core'

class Address extends Shape {
  static override type = 'fw-test.Address'
  @mw declare city: string
  @mw declare zip: string
}

class Line extends Shape {
  static override type = 'fw-test.Line'
  @mw declare sku: string
  @mw declare qty: number
}

class Billing extends Value {
  static override type = 'fw-test.Billing'
  @mw declare label: string
}

class Order extends Shape {
  static override type = 'fw-test.Order'
  @mw declare name: string
  @mw(Address) declare shipTo: Address
  @mw(Line, { array: true }) declare items: ShapeArray<Line>
  @mw(Billing) declare billing: Billing
}

const order = (raw: object = {}) =>
  Order.fromRaw({
    name: 'Ada',
    shipTo: { city: 'Rotterdam', zip: '3011' },
    items: [{ sku: 'A-1', qty: 1 }],
    billing: { label: 'Home' },
    ...raw,
  })

class ShipToForm extends FormHarness {
  @field(InputHarness) declare city: InputHarness
}

class OrderForm extends FormHarness {
  @field(InputHarness) declare name: InputHarness
  @field(InputHarness, 'shipTo.city') declare city: InputHarness
  @field(InputHarness, 'items.0.sku') declare sku: InputHarness
  @field(InputHarness, 'billing.label') declare label: InputHarness
  @form(ShipToForm) declare shipTo: ShipToForm
}

/** `shapeSchema` checks raw JSON, so the form gives it `rawOf(model)`. */
const rawSchema = (schema: ReturnType<typeof shapeSchema>) => ({
  '~standard': {
    version: 1 as const,
    vendor: 'test' as const,
    validate: (model: unknown) => schema['~standard'].validate(rawOf(model as Shape)),
  },
})

module('Integration | millwork', function (hooks) {
  setupRenderingTest(hooks)

  let ui: OrderForm
  hooks.beforeEach(function () {
    ui = new OrderForm()
  })

  test('reads and writes nested shape and shape array paths', async function (assert) {
    const model = order()

    await render(
      <template>
        <Form @model={{model}} @adapter={{millworkAdapter}} as |f|>
          <f.Field @for="shipTo.city" @label="City" />
          <f.Field @for="items.0.sku" @label="SKU" />
        </Form>
        <output data-test-city>{{model.shipTo.city}}</output>
      </template>,
    )

    assert.strictEqual(ui.city.value, 'Rotterdam')
    assert.strictEqual(ui.sku.value, 'A-1')
    assert.false(ui.isDirty)

    await ui.city.fillIn('Delft')
    await ui.sku.fillIn('B-2')

    assert.strictEqual(model.shipTo.city, 'Delft')
    assert.strictEqual(model.items[0]!.sku, 'B-2')
    await testElement('city').should.readAs('Delft') // other UI sees the edit
    assert.true(model.isDirty)
    assert.true(ui.isDirty)
    assert.deepEqual(
      model.changes().map(c => c.path.join('.')),
      ['shipTo.city', 'items.0.sku'],
    )
  })

  test('a write inside a value replaces the value', async function (assert) {
    const model = order()
    const before = model.billing

    await render(
      <template>
        <Form @model={{model}} @adapter={{millworkAdapter}} as |f|>
          <f.Field @for="billing.label" @label="Billing" />
        </Form>
      </template>,
    )

    await ui.label.fillIn('Office')

    assert.strictEqual(model.billing.label, 'Office')
    assert.notStrictEqual(model.billing, before, 'a new value, made with with()')
    assert.strictEqual(before.label, 'Home', 'the old value did not change')
    assert.strictEqual(ui.label.value, 'Office')
  })

  test('reset rolls the shape back', async function (assert) {
    const model = order()

    await render(
      <template>
        <Form @model={{model}} @adapter={{millworkAdapter}} as |f|>
          <f.Field @for="name" @label="Name" />
          <f.Field @for="shipTo.city" @label="City" />
          <f.Field @for="billing.label" @label="Billing" />
          <f.Reset />
        </Form>
        <output data-test-city>{{model.shipTo.city}}</output>
      </template>,
    )

    await ui.name.fillIn('Grace')
    await ui.city.fillIn('Delft')
    await ui.label.fillIn('Office')
    await ui.reset()

    assert.false(model.isDirty)
    assert.false(ui.isDirty)
    assert.strictEqual(ui.name.value, 'Ada')
    assert.strictEqual(ui.city.value, 'Rotterdam')
    assert.strictEqual(ui.label.value, 'Home')
    await testElement('city').should.readAs('Rotterdam')
  })

  test('a nested form over a nested shape rolls back only its path', async function (assert) {
    const model = order()

    await render(
      <template>
        <Form @model={{model}} @adapter={{millworkAdapter}} as |f|>
          <f.Field @for="name" @label="Name" />
          <f.Form @model={{model.shipTo}} @name="shipTo" as |s|>
            <s.Field @for="city" @label="City" />
            <s.Reset />
          </f.Form>
        </Form>
      </template>,
    )

    await ui.name.fillIn('Grace')
    await ui.shipTo.city.fillIn('Delft')
    await ui.shipTo.reset()

    assert.strictEqual(ui.shipTo.city.value, 'Rotterdam')
    assert.strictEqual(model.name, 'Grace', 'the edit outside the nested form stays')
    assert.deepEqual(
      model.changes().map(c => c.path.join('.')),
      ['name'],
    )
  })

  test('a nested shape changed outside its fields still saves', async function (assert) {
    const model = order()
    model.shipTo.zip = '2611'
    let saves = 0
    const save = () => {
      saves++
    }

    await render(
      <template>
        <Form @model={{model}} @adapter={{millworkAdapter}} @onSubmit={{save}} as |f|>
          <f.Form @model={{model.shipTo}} @name="shipTo" @onSubmit={{save}} as |s|>
            <s.Field @for="city" @label="City" />
          </f.Form>
        </Form>
      </template>,
    )

    await ui.submit()
    assert.strictEqual(saves, 2, 'needsSave reads isDirty')
  })

  test('shapeSchema issue paths show on their fields', async function (assert) {
    const model = order({ items: [{ qty: 1 }] })
    const validator = rawSchema(shapeSchema(Order))

    await render(
      <template>
        <Form @model={{model}} @adapter={{millworkAdapter}} @validator={{validator}} as |f|>
          <f.Errors />
          <f.Field @for="items.0.sku" @label="SKU" />
        </Form>
      </template>,
    )

    await ui.submit()
    assert.deepEqual(ui.sku.errors, ['[millwork] items.0.sku: required'])
    assert.deepEqual(ui.errors, [], 'no issue is left without a field')
  })
})
