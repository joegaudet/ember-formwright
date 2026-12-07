import { tracked } from '@glimmer/tracking'
import type { TOC } from '@ember/component/template-only'
import { Form, type ErrorMap } from '@ember-formwright/ember'

export class Line {
  @tracked sku = ''
  @tracked quantity: number | null = 1
}

export class Order {
  @tracked customer = 'Ada'
  @tracked lines: Line[] = [Object.assign(new Line(), { sku: 'OAK', quantity: 2 })]
}

export const createModel = () => new Order()

const newLine = () => new Line()

// Errors by path: "lines.0.sku" shows on the sku field of the first item.
const rules = (order: Order): ErrorMap<Order> => {
  const errors: Record<string, string[]> = {}
  order.lines.forEach((line, i) => {
    if (!line.sku) errors[`lines.${i}.sku`] = ['Enter a SKU']
  })
  return errors as ErrorMap<Order>
}

const OrderForm: TOC<{ Args: { model: Order } }> = <template>
  <Form @model={{@model}} @name="order" @validator={{rules}} as |f|>
    <f.Field @for="customer" @label="Customer" />
    <f.List @for="lines" @add={{newLine}} @legend="Line items" as |l|>
      <l.Item as |item|>
        <item.Field @for="sku" @label="SKU" />
        <item.Field @for="quantity" @control="number" @label="Quantity" />
        <item.MoveUp />
        <item.MoveDown />
        <item.Remove />
      </l.Item>
      <l.Empty>No line items yet.</l.Empty>
      <l.Add>Add line item</l.Add>
    </f.List>
    <f.Submit>Save order</f.Submit>
    <f.Reset />
  </Form>
</template>

export default OrderForm
