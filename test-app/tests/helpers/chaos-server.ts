import { MemoryStore, withIdempotency } from '@ember-formwright/idempotency'

/** One order of the fake API. */
export interface Order {
  id: number
  sku: string
  qty: number
}

export interface ChaosOptions {
  /** Drop the response of each request whose number divides by this. Default 5: 1 in 5. */
  dropEvery?: number
  /** Put the idempotency middleware in front of the handler. Default true. */
  idempotent?: boolean
}

/**
 * A fake order API in the page. The handler saves each order. Then the network drops 1
 * response in 5, so the client gets an error for an order that the server saved.
 */
export class ChaosServer {
  readonly orders: Order[] = []
  /** The requests that got a saved response. */
  replays = 0
  /** The responses that the network dropped. */
  dropped = 0
  private requests = 0
  private readonly dropEvery: number
  private readonly handler: (request: Request) => Promise<Response>

  constructor({ dropEvery = 5, idempotent = true }: ChaosOptions = {}) {
    this.dropEvery = dropEvery
    const create = async (request: Request): Promise<Response> => {
      const body = (await request.json()) as Omit<Order, 'id'>
      const order = { id: this.orders.length + 1, ...body }
      this.orders.push(order)
      return Response.json(order, { status: 201, headers: { Location: `/orders/${order.id}` } })
    }
    this.handler = idempotent
      ? withIdempotency(create, {
          store: new MemoryStore(),
          scope: () => 'test-user',
          onEvent: event => {
            if (event.type === 'replayed') this.replays++
          },
        })
      : create
  }

  /** The `fetch` of the app. */
  fetch = async (url: string, init: RequestInit): Promise<Response> => {
    const response = await this.handler(new Request(new URL(url, window.location.origin), init))
    this.requests++
    if (this.requests % this.dropEvery === 0) {
      this.dropped++
      throw new TypeError('Failed to fetch')
    }
    return response
  }
}
