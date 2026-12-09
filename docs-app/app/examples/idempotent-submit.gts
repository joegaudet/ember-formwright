import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import {
  Form,
  IdempotencyError,
  idempotencyHeaders,
  type SaveContext,
} from '@ember-formwright/ember'
import { MemoryStore, withIdempotency } from '@ember-formwright/idempotency'
import { Checkbox, Label } from '@ember-joinery/ember'

export class Order {
  @tracked sku = 'TBL-OAK-180'
  @tracked qty: number | null = 1
}

export const createModel = () => new Order()

interface SavedOrder {
  id: number
  sku: string
  qty: number
}

interface Post {
  method: 'POST'
  headers: Record<string, string>
  body: string
}

/**
 * A fake order API in the page. A real app has this on its server: the handler, and the
 * middleware in front of it. The fake network can lose the next response.
 */
class OrderApi {
  @tracked orders: SavedOrder[] = []
  @tracked loseNext = false

  handler = withIdempotency(
    async (request: Request) => {
      const body = (await request.json()) as Omit<SavedOrder, 'id'>
      const order = { id: this.orders.length + 1, ...body }
      this.orders = [...this.orders, order]
      return Response.json(order, { status: 201 })
    },
    { store: new MemoryStore(), scope: () => 'the user of the session' },
  )

  async fetch(url: string, init: Post): Promise<Response> {
    const response = await this.handler(new Request(new URL(url, window.location.href), init))
    if (this.loseNext) {
      this.loseNext = false
      throw new TypeError('The network lost the response.')
    }
    return response
  }
}

export default class OrderForm extends Component<{ Args: { model: Order } }> {
  api = new OrderApi()
  @tracked message = ''

  // The form gives each save a key. A retry of the same data gets the same key.
  save = async (order: Order, { idempotencyKey }: SaveContext) => {
    const response = await this.api.fetch('/api/orders', {
      method: 'POST',
      headers: { ...idempotencyHeaders(idempotencyKey), 'Content-Type': 'application/json' },
      body: JSON.stringify({ sku: order.sku, qty: order.qty }),
    })
    if (!response.ok) {
      throw (await IdempotencyError.from(response)) ?? new Error(`HTTP ${response.status}`)
    }
    const { id } = (await response.json()) as SavedOrder
    this.message = response.headers.has('Idempotent-Replayed')
      ? `Order ${id} is saved. The server sent it again.`
      : `Order ${id} is saved.`
  }

  // A key-reused problem shows its message in <f.Errors>; the form does that.
  failed = (error: unknown) => {
    this.message =
      error instanceof IdempotencyError ? '' : 'The network lost the response. Submit again.'
  }

  loseNext = (checked: boolean | 'indeterminate') => {
    this.api.loseNext = checked === true
  }

  <template>
    <Form
      @model={{@model}}
      @name="order"
      @onSubmit={{this.save}}
      @failedSubmit={{this.failed}}
      as |f|
    >
      <f.Errors />
      <f.Field @for="qty" @control="number" @label="Quantity" />

      <div class="actions">
        <f.Submit>Place order</f.Submit>
      </div>

      <p class="status" aria-live="polite">{{this.message}}</p>
      {{#if f.state.idempotencyKey}}
        <p>The retry sends the key <code>{{f.state.idempotencyKey}}</code> again.</p>
      {{/if}}
    </Form>

    <fieldset class="network">
      <legend>The network</legend>
      <Label>
        <Checkbox @checked={{this.api.loseNext}} @onCheckedChange={{this.loseNext}} />
        Lose the next response
      </Label>
    </fieldset>

    <h4 id="orders-on-the-server">Orders on the server</h4>
    <ul class="orders" aria-labelledby="orders-on-the-server">
      {{#each this.api.orders as |saved|}}
        <li>Order {{saved.id}}: {{saved.qty}} × {{saved.sku}}</li>
      {{else}}
        <li>None</li>
      {{/each}}
    </ul>
  </template>
}
