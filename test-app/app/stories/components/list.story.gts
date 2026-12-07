import { tracked } from '@glimmer/tracking'
import { Form, type ErrorMap } from '@ember-formwright/ember'
import { createStoryActions, createStoryProps } from '@jig-ts/ember'

class Line {
  @tracked sku: string
  @tracked quantity: number | null
  constructor(sku = '', quantity: number | null = 1) {
    this.sku = sku
    this.quantity = quantity
  }
}

const order = {
  customer: 'Ada Lovelace',
  lines: [new Line('OAK-SHELF-90', 2), new Line('WALNUT-BOX', 1)],
}
const newLine = () => new Line()

/** A root rule: its errors at `lines.<n>.<field>` show on the fields of each item. */
const rules = (o: typeof order): ErrorMap =>
  Object.fromEntries(
    o.lines.flatMap((line, i) => [
      ...(line.sku ? [] : [[`lines.${i}.sku`, ['Enter a SKU']]]),
      ...(line.quantity && line.quantity >= 1
        ? []
        : [[`lines.${i}.quantity`, ['Enter a quantity of 1 or more']]]),
    ]),
  )

export const story = {
  name: 'Formwright/Components/List',
  props: createStoryProps({
    legend: { type: 'string', label: 'Legend', defaultValue: 'Line items' },
    move: {
      type: 'boolean',
      label: 'Move buttons',
      defaultValue: true,
      description: 'Show the buttons that move an item up and down.',
    },
  }),
  actions: createStoryActions({
    onSubmit: () => 'submitted',
    onChange: (path: unknown) => `${String(path)} changed`,
  }),
}

export const template = <template>
  <Form
    @model={{order}}
    @name="order"
    @validator={{rules}}
    @onSubmit={{story.actions.onSubmit}}
    @onChange={{story.actions.onChange}}
    as |f|
  >
    <f.Field @for="customer" @label="Customer" />
    <f.List @for="lines" @add={{newLine}} @legend={{story.props.legend}} as |l|>
      <l.Item as |item|>
        <item.Field @for="sku" @label="SKU" />
        <item.Field @for="quantity" @control="number" @label="Quantity" />
        {{#if story.props.move}}
          <item.MoveUp />
          <item.MoveDown />
        {{/if}}
        <item.Remove />
      </l.Item>
      <l.Empty><p>No line items yet. Add the first one.</p></l.Empty>
      <l.Add>Add line item</l.Add>
    </f.List>
    <f.Submit>Save order</f.Submit>
    <f.Reset />
  </Form>
</template>
