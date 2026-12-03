import type { TOC } from '@ember/component/template-only'
import { Form } from '@ember-formwright/ember'
import { millworkAdapter } from '@ember-formwright/millwork'
import type { ShapeArray } from '@millwork-ts/core'
import { Shape, Value, field } from '@millwork-ts/core'

export class Address extends Shape {
  static override type = 'guide.Address'
  @field declare city: string
}

export class Line extends Shape {
  static override type = 'guide.Line'
  @field declare sku: string
}

/** A value is immutable: the adapter replaces it with `with()`. */
export class Contact extends Value {
  static override type = 'guide.Contact'
  @field declare name: string
}

export class Order extends Shape {
  static override type = 'guide.Order'
  @field(Contact) declare contact: Contact
  @field(Address) declare shipTo: Address
  @field(Line, { array: true }) declare items: ShapeArray<Line>
}

export const createModel = () =>
  Order.fromRaw({
    contact: { name: 'Ada' },
    shipTo: { city: 'Rotterdam' },
    items: [{ sku: 'A-1' }],
  })

const OrderForm: TOC<{ Args: { model: Order } }> = <template>
  <Form @model={{@model}} @adapter={{millworkAdapter}} @name="order" as |f|>
    <f.Field @for="contact.name" @label="Contact" />
    <f.Field @for="items.0.sku" @label="First item SKU" />
    <f.Form @model={{@model.shipTo}} @name="shipTo" @legend="Ship to" as |s|>
      <s.Field @for="city" @label="City" />
      <s.Reset />
    </f.Form>
    <p>Status: <output data-test-status>{{f.state.status.value}}</output></p>
    <f.Reset />
  </Form>
</template>

export default OrderForm
