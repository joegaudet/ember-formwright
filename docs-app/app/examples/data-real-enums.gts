import { Enum } from '@real-enums/core'
import { tracked } from '@glimmer/tracking'
import type { TOC } from '@ember/component/template-only'
import { array } from '@ember/helper'
import { Form } from '@ember-formwright/ember'
import { enumOptions, enumValue } from '@ember-formwright/real-enums'

export class OrderState extends Enum {
  static Pending = OrderState.of('pending')
  static Shipped = OrderState.of('shipped')
  static Delivered = OrderState.of('delivered')
  static Cancelled = OrderState.of('cancelled')
}

export class Order {
  /** Holds the enum member itself. */
  @tracked state: OrderState | null = OrderState.Pending
  /** Holds the raw string, as an API would send it. */
  @tracked nextState = 'shipped'
}

export const createModel = () => new Order()

const OrderForm: TOC<{ Args: { model: Order } }> = <template>
  <Form @model={{@model}} @name="order" as |f|>
    <f.Field @for="state" @control="select" @label="State" @options={{enumOptions OrderState}} />
    <f.Field
      @for="nextState"
      @control="radio"
      @label="Move to"
      @options={{enumOptions OrderState except=(array OrderState.Pending)}}
      @optionKey={{enumValue}}
      @storeKey={{true}}
    />
  </Form>
</template>

export default OrderForm
