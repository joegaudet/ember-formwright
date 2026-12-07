import { module, test } from 'qunit'
import { setupRenderingTest } from 'test-app/tests/helpers'
import { render } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { Form, type ErrorMap } from '@ember-formwright/ember'
import type { ListHarness } from '@ember-formwright/test-support'
import {
  FormHarness,
  InputHarness,
  NumberHarness,
  field,
  list,
} from '@ember-formwright/test-support'

class Line {
  @tracked sku: string
  @tracked quantity: number | null
  constructor(sku = '', quantity: number | null = 1) {
    this.sku = sku
    this.quantity = quantity
  }
}

class Order {
  @tracked customer = 'Ada'
  @tracked lines: Line[] = [new Line('OAK', 2), new Line('WALNUT', 1)]
}

class LineForm extends FormHarness {
  @field(InputHarness) declare sku: InputHarness
  @field(NumberHarness) declare quantity: NumberHarness
}

class OrderForm extends FormHarness {
  @field(InputHarness) declare customer: InputHarness
  @list(LineForm) declare lines: ListHarness<LineForm>
}

const newLine = () => new Line()

module('Integration | f.List', function (hooks) {
  setupRenderingTest(hooks)

  let ui: OrderForm
  hooks.beforeEach(function () {
    ui = new OrderForm()
  })

  test('it renders an item form for each element, and add appends a new array', async function (assert) {
    const order = new Order()
    const before = order.lines

    await render(
      <template>
        <Form @model={{order}} @name="order" as |f|>
          <f.List @for="lines" @add={{newLine}} as |l|>
            <l.Item as |item|>
              <item.Field @for="sku" @label="SKU" />
              <item.Field @for="quantity" @control="number" @label="Quantity" />
            </l.Item>
            <l.Add>Add line item</l.Add>
          </f.List>
          <span data-test-dirty>{{if f.state.isDirty "dirty" "clean"}}</span>
        </Form>
      </template>,
    )

    assert.strictEqual(ui.lines.length, 2)
    assert.strictEqual(ui.lines.item(0).sku.value, 'OAK')
    assert.dom('[data-test-dirty]').hasText('clean')

    await ui.lines.add()
    assert.strictEqual(ui.lines.length, 3)
    assert.notStrictEqual(order.lines, before, 'a new array, so tracking sees the change')
    assert.strictEqual(order.lines.length, 3)
    assert.dom('[data-test-dirty]').hasText('dirty')
    assert.strictEqual(
      document.activeElement,
      ui.lines.item(2).sku.control,
      'focus goes to the first control of the new item',
    )
  })

  test('an edit, then a move, then reset puts back the values and the order', async function (assert) {
    const order = new Order()
    const [oak, walnut] = order.lines

    await render(
      <template>
        <Form @model={{order}} @name="order" as |f|>
          <f.List @for="lines" @add={{newLine}} as |l|>
            <l.Item as |item|>
              <item.Field @for="sku" @label="SKU" />
              <item.Field @for="quantity" @control="number" @label="Quantity" />
              <item.MoveUp />
              <item.MoveDown />
              <item.Remove />
            </l.Item>
          </f.List>
          <span data-test-dirty>{{if f.state.isDirty "dirty" "clean"}}</span>
          <f.Reset />
        </Form>
      </template>,
    )

    await ui.lines.item(1).quantity.fillIn('5')
    await ui.lines.move(1, 0)

    assert.deepEqual(order.lines, [walnut, oak], 'the items moved')
    assert.strictEqual(ui.lines.item(0).sku.value, 'WALNUT')
    assert.strictEqual(ui.lines.item(0).quantity.value, 5, 'the edit moved with its item')
    assert.dom('[data-test-dirty]').hasText('dirty')

    await ui.reset()
    assert.deepEqual(order.lines, [oak, walnut], 'the order is back')
    assert.strictEqual(walnut!.quantity, 1, 'the edit is gone')
    assert.dom('[data-test-dirty]').hasText('clean')
  })

  test('remove takes an item out, and reset brings it back', async function (assert) {
    const order = new Order()
    const [oak, walnut] = order.lines

    await render(
      <template>
        <Form @model={{order}} @name="order" as |f|>
          <f.List @for="lines" @add={{newLine}} as |l|>
            <l.Item as |item|>
              <item.Field @for="sku" @label="SKU" />
              <item.Remove />
            </l.Item>
            <l.Add>Add line item</l.Add>
          </f.List>
          <f.Reset />
        </Form>
      </template>,
    )

    await ui.lines.remove(0)
    assert.deepEqual(order.lines, [walnut])
    assert.strictEqual(ui.lines.length, 1)
    assert.strictEqual(
      document.activeElement,
      document.querySelector('[data-test-fw-list-add]'),
      'focus goes to the add button',
    )

    await ui.reset()
    assert.deepEqual(order.lines, [oak, walnut])
  })

  test('a root error at lines.1.quantity shows on the field of item 2', async function (assert) {
    const order = new Order()
    order.lines[1]!.quantity = null
    const rules = (o: Order): ErrorMap =>
      Object.fromEntries(
        o.lines.flatMap((line, i) =>
          line.quantity && line.quantity >= 1
            ? []
            : [[`lines.${i}.quantity`, ['Enter a quantity of 1 or more']]],
        ),
      )
    let saved = false
    const save = () => {
      saved = true
    }

    await render(
      <template>
        <Form @model={{order}} @name="order" @validator={{rules}} @onSubmit={{save}} as |f|>
          <f.List @for="lines" @add={{newLine}} as |l|>
            <l.Item as |item|>
              <item.Field @for="quantity" @control="number" @label="Quantity" />
            </l.Item>
          </f.List>
          <f.Errors />
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.submit()
    assert.false(saved)
    assert.deepEqual(ui.lines.item(1).quantity.errors, ['Enter a quantity of 1 or more'])
    assert.deepEqual(ui.lines.item(0).quantity.errors, [])
    assert.deepEqual(ui.errors, [], 'the error is not shown again at the form level')
  })

  test('the empty block shows when the list has no items', async function (assert) {
    const order = new Order()
    order.lines = []

    await render(
      <template>
        <Form @model={{order}} @name="order" as |f|>
          <f.List @for="lines" @add={{newLine}} as |l|>
            <l.Item as |item|>
              <item.Field @for="sku" @label="SKU" />
            </l.Item>
            <l.Empty><p data-test-empty>No line items yet.</p></l.Empty>
            <l.Add>Add line item</l.Add>
          </f.List>
        </Form>
      </template>,
    )

    assert.dom('[data-test-empty]').exists()
    await ui.lines.add()
    assert.dom('[data-test-empty]').doesNotExist()
  })

  test('the item buttons have names with the item number, and the list is accessible', async function (assert) {
    const order = new Order()

    await render(
      <template>
        <Form @model={{order}} @name="order" as |f|>
          <f.List @for="lines" @add={{newLine}} @legend="Line items" as |l|>
            <l.Item as |item|>
              <item.Field @for="sku" @label="SKU" />
              <item.MoveUp />
              <item.MoveDown />
              <item.Remove />
            </l.Item>
            <l.Add>Add line item</l.Add>
          </f.List>
        </Form>
      </template>,
    )

    assert
      .dom('[data-test-fw-form="lines.1"] [data-test-fw-list-remove]')
      .hasAria('label', 'Remove item 2')
    assert
      .dom('[data-test-fw-form="lines.1"] [data-test-fw-list-up]')
      .hasAria('label', 'Move item 2 up')
    assert.dom('[data-test-fw-form="lines.0"] [data-test-fw-list-up]').isDisabled()
    assert.dom('[data-test-fw-form="lines.1"] [data-test-fw-list-down]').isDisabled()
    await a11yAudit()
    assert.ok(true, 'no accessibility violations')
  })
})
