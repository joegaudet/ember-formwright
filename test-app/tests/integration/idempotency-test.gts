import { module, test } from 'qunit'
import { testElement } from '@ember-formwright/test-support'
import { setupRenderingTest } from 'test-app/tests/helpers'
import { render } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import {
  Form,
  IdempotencyError,
  SubmissionKey,
  idempotencyHeaders,
  pojoAdapter,
  type ModelAdapter,
  type SaveContext,
} from '@ember-formwright/ember'
import { messages } from '@ember-formwright/ember/messages'
import { TestForm } from 'test-app/tests/helpers/test-form'
import { ChaosServer } from 'test-app/tests/helpers/chaos-server'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const TYPE = 'https://ember-workbench.dev/formwright/guide/going-further/idempotency.md#'
const KEY_REUSED = 'This form changed since the last try. Submit again.'

function problem(name: string, status: number, headers: Record<string, string> = {}) {
  const title = 'Idempotency-Key is already used'
  return new Response(JSON.stringify({ type: `${TYPE}${name}`, title, status }), {
    status,
    headers: { 'Content-Type': 'application/problem+json', ...headers },
  })
}

class Order {
  @tracked sku = 'TBL-OAK-180'
  @tracked qty: number | null = 0
  address = { city: 'Rotterdam' }
}

/** A save that fails the first `failures` times. It records the key of each call. */
function flaky(failures: number) {
  const keys: string[] = []
  const save = (_model: object, context: SaveContext) => {
    keys.push(context.idempotencyKey)
    return keys.length <= failures
      ? Promise.reject(new TypeError('Failed to fetch'))
      : Promise.resolve()
  }
  return { keys, save }
}

const ignore = () => {}

module('Unit | idempotency helpers', function () {
  test('idempotencyHeaders writes the key as a Structured Field string', function (assert) {
    assert.deepEqual(idempotencyHeaders('8e03978e-40d5-43e8-bc93-6894a57f9324'), {
      'Idempotency-Key': '"8e03978e-40d5-43e8-bc93-6894a57f9324"',
    })
  })

  test('IdempotencyError.from reads a key-reused problem of the protocol', async function (assert) {
    const response = problem('key-reused', 422)
    const error = await IdempotencyError.from(response)

    assert.true(error instanceof IdempotencyError)
    assert.true(error instanceof Error)
    assert.strictEqual(error?.name, 'IdempotencyError')
    assert.strictEqual(error?.type, `${TYPE}key-reused`)
    assert.strictEqual(error?.status, 422)
    assert.strictEqual(error?.retryAfter, undefined)
    assert.strictEqual(error?.message, 'Idempotency-Key is already used')
    assert.strictEqual(((await response.json()) as { status: number }).status, 422, 'body unread')
  })

  test('IdempotencyError.from reads Retry-After of an in-progress problem', async function (assert) {
    const error = await IdempotencyError.from(problem('in-progress', 409, { 'Retry-After': '1' }))
    assert.strictEqual(error?.status, 409)
    assert.strictEqual(error?.retryAfter, 1)
  })

  test('IdempotencyError.from returns null for any other response', async function (assert) {
    const others = [
      Response.json({ id: 41 }, { status: 201 }),
      new Response('{"type":"about:blank","status":422}', {
        status: 422,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
      new Response('{not json', {
        status: 422,
        headers: { 'Content-Type': 'application/problem+json' },
      }),
      new Response('Internal Server Error', { status: 500 }),
    ]
    for (const response of others) assert.strictEqual(await IdempotencyError.from(response), null)
  })

  test('SubmissionKey keeps one key until it is dropped', function (assert) {
    const key = new SubmissionKey()
    assert.strictEqual(key.current, undefined)
    const first = key.take()
    assert.ok(UUID.test(first), first)
    assert.strictEqual(key.take(), first)
    assert.strictEqual(key.current, first)
    key.drop()
    assert.strictEqual(key.current, undefined)
    assert.notStrictEqual(key.take(), first)
  })
})

module('Integration | Idempotent submits', function (hooks) {
  setupRenderingTest(hooks)

  let ui: TestForm
  hooks.beforeEach(function () {
    ui = new TestForm()
  })

  test('@onSubmit gets the model and the key of the save', async function (assert) {
    const order = new Order()
    const calls: [unknown, string][] = []
    const onSubmit = (model: Order, context: SaveContext) => {
      calls.push([model, context.idempotencyKey])
      return Promise.reject(new TypeError('Failed to fetch'))
    }

    await render(
      <template>
        <Form @model={{order}} @onSubmit={{onSubmit}} @failedSubmit={{ignore}} as |f|>
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <output data-test-key>{{f.state.idempotencyKey}}</output>
          <f.Submit />
        </Form>
      </template>,
    )

    await testElement('key').should.readAs('') // no key before the first save
    await ui.submit()
    const [model, key] = calls[0]!
    assert.strictEqual(model, order)
    assert.ok(UUID.test(key), key)
    await testElement('key').should.readAs(key) // f.state shows the kept key
    await a11yAudit()
  })

  test('a save that does not read the key makes none, so it works with no crypto.randomUUID', async function (assert) {
    // A context that is not secure (plain HTTP to a host that is not localhost) has no randomUUID.
    Object.defineProperty(crypto, 'randomUUID', { value: undefined, configurable: true })
    try {
      const order = new Order()
      let saved = 0
      const onSubmit = () => {
        saved++
      }

      await render(
        <template>
          <Form @model={{order}} @onSubmit={{onSubmit}} as |f|>
            <f.Field @for="qty" @control="number" @label="Quantity" />
            <output data-test-key>{{f.state.idempotencyKey}}</output>
            <f.Submit />
          </Form>
        </template>,
      )

      await ui.qty.fillIn(2)
      await ui.submit()
      assert.strictEqual(saved, 1)
      assert.strictEqual(ui.status, 'clean')
      await testElement('key').should.readAs('')
      await a11yAudit()
    } finally {
      Reflect.deleteProperty(crypto, 'randomUUID')
    }
  })

  test('a retry with no change sends the same key', async function (assert) {
    const order = new Order()
    const api = flaky(2)

    await render(
      <template>
        <Form @model={{order}} @onSubmit={{api.save}} @failedSubmit={{ignore}} as |f|>
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.qty.fillIn(2)
    await ui.submit()
    await ui.submit()
    await ui.submit()
    assert.strictEqual(api.keys.length, 3)
    assert.strictEqual(new Set(api.keys).size, 1, 'one key for the three saves of one payload')
    await a11yAudit()
  })

  test('a change after a failure gets a new key', async function (assert) {
    const order = new Order()
    const api = flaky(1)

    await render(
      <template>
        <Form @model={{order}} @onSubmit={{api.save}} @failedSubmit={{ignore}} as |f|>
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.qty.fillIn(2)
    await ui.submit()
    await ui.qty.fillIn(3)
    await ui.submit()
    assert.notStrictEqual(api.keys[1], api.keys[0])
    await a11yAudit()
  })

  test('a successful submit drops the key', async function (assert) {
    const order = new Order()
    const api = flaky(0)

    await render(
      <template>
        <Form @model={{order}} @onSubmit={{api.save}} as |f|>
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <output data-test-key>{{f.state.idempotencyKey}}</output>
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.qty.fillIn(2)
    await ui.submit()
    await testElement('key').should.readAs('')
    await ui.qty.fillIn(3)
    await ui.submit()
    await ui.submit()
    assert.strictEqual(new Set(api.keys).size, 3, 'each save after a success has a new key')
    await a11yAudit()
  })

  test('a reset drops the key', async function (assert) {
    const order = new Order()
    const api = flaky(1)

    await render(
      <template>
        <Form @model={{order}} @onSubmit={{api.save}} @failedSubmit={{ignore}} as |f|>
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
          <f.Reset />
        </Form>
      </template>,
    )

    await ui.submit()
    await ui.reset()
    await ui.submit()
    assert.notStrictEqual(api.keys[1], api.keys[0])
    await a11yAudit()
  })

  test('the save of an adapter gets the context, and a save with no parameter works as before', async function (assert) {
    const order = new Order()
    const keys: string[] = []
    const adapter: ModelAdapter<Order> = {
      ...(pojoAdapter as ModelAdapter<Order>),
      save: (_model, context) => {
        keys.push(context!.idempotencyKey)
      },
    }
    const counts: number[] = []
    const legacy = {
      qty: 1,
      save(...args: unknown[]) {
        counts.push(args.length)
        return Promise.resolve()
      },
    }

    await render(
      <template>
        <Form @model={{order}} @adapter={{adapter}} @name="order" as |f|>
          <f.Submit />
        </Form>
        <Form @model={{legacy}} @name="legacy" as |f|>
          <f.Submit />
        </Form>
      </template>,
    )

    await new TestForm('order').submit()
    await new TestForm('legacy').submit()
    assert.ok(UUID.test(keys[0]!), keys[0])
    assert.deepEqual(counts, [0], 'model.save() is called as in version 4')
    await a11yAudit()
  })

  test('each form of a tree keeps its own key through a failure', async function (assert) {
    const order = new Order()
    const orderApi = flaky(0)
    const addressApi = flaky(1)

    await render(
      <template>
        <Form @model={{order}} @onSubmit={{orderApi.save}} @failedSubmit={{ignore}} as |f|>
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Form
            @model={{order.address}}
            @name="address"
            @legend="Address"
            @onSubmit={{addressApi.save}}
            as |a|
          >
            <a.Field @for="city" @label="City" />
          </f.Form>
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.address.city.fillIn('Lisbon')
    await ui.submit()
    await ui.submit()
    assert.strictEqual(orderApi.keys.length, 2)
    assert.strictEqual(addressApi.keys.length, 2)
    assert.strictEqual(orderApi.keys[1], orderApi.keys[0], 'the order keeps its key')
    assert.strictEqual(addressApi.keys[1], addressApi.keys[0], 'the address keeps its key')
    assert.notStrictEqual(orderApi.keys[0], addressApi.keys[0], 'each form has its own key')
    await a11yAudit()
  })

  test('a change in a nested form drops its key and the key of each parent', async function (assert) {
    const order = new Order()
    const orderApi = flaky(0)
    const addressApi = flaky(1)

    await render(
      <template>
        <Form @model={{order}} @onSubmit={{orderApi.save}} @failedSubmit={{ignore}} as |f|>
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Form
            @model={{order.address}}
            @name="address"
            @legend="Address"
            @onSubmit={{addressApi.save}}
            as |a|
          >
            <a.Field @for="city" @label="City" />
          </f.Form>
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.address.city.fillIn('Lisbon')
    await ui.submit()
    await ui.address.city.fillIn('Porto')
    await ui.submit()
    assert.notStrictEqual(addressApi.keys[1], addressApi.keys[0], 'the address has a new key')
    assert.notStrictEqual(orderApi.keys[1], orderApi.keys[0], 'its payload can hold the address')
    await a11yAudit()
  })

  test('a key-reused problem drops the key and shows a message in f.Errors', async function (assert) {
    const order = new Order()
    const keys: string[] = []
    const failures: unknown[] = []
    const onSubmit = async (_model: Order, { idempotencyKey }: SaveContext) => {
      keys.push(idempotencyKey)
      if (keys.length === 1) throw await IdempotencyError.from(problem('key-reused', 422))
    }
    const failedSubmit = (error: unknown) => failures.push(error)

    await render(
      <template>
        <Form @model={{order}} @onSubmit={{onSubmit}} @failedSubmit={{failedSubmit}} as |f|>
          <f.Errors />
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.qty.fillIn(2)
    await ui.submit()
    assert.deepEqual(ui.errors, [KEY_REUSED])
    await testElement('fw-errors').attribute('aria-live').should.equal('polite')
    assert.true(failures[0] instanceof IdempotencyError, '@failedSubmit gets the error')
    assert.strictEqual(messages.keyReused.id, 'formwright.form.keyReused')
    assert.strictEqual(messages.keyReused.message, KEY_REUSED)
    await a11yAudit()

    await ui.submit()
    assert.notStrictEqual(keys[1], keys[0], 'the next submit sends a new key')
    assert.deepEqual(ui.errors, [], 'the message goes away with the next save')
  })

  test('the chaos server: 100 submits make 100 orders', async function (assert) {
    const order = new Order()
    const server = new ChaosServer({ dropEvery: 5 })
    const onSubmit = async (model: Order, { idempotencyKey }: SaveContext) => {
      const response = await server.fetch('/orders', {
        method: 'POST',
        headers: { ...idempotencyHeaders(idempotencyKey), 'Content-Type': 'application/json' },
        body: JSON.stringify({ sku: model.sku, qty: model.qty }),
      })
      if (!response.ok) throw (await IdempotencyError.from(response)) ?? new Error('Not saved')
    }

    await render(
      <template>
        <Form @model={{order}} @onSubmit={{onSubmit}} @failedSubmit={{ignore}} as |f|>
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
        </Form>
      </template>,
    )

    for (let qty = 1; qty <= 100; qty++) {
      await ui.qty.fillIn(qty)
      for (let tries = 0; tries < 5; tries++) {
        await ui.submit()
        if (ui.status === 'clean') break
      }
    }

    assert.strictEqual(server.orders.length, 100)
    assert.deepEqual(
      server.orders.map(o => o.qty),
      Array.from({ length: 100 }, (_, i) => i + 1),
    )
    // 124 requests: 100 saves, then a retry for each of the 24 lost responses.
    assert.strictEqual(server.dropped, 24, '1 response in 5 is lost')
    assert.strictEqual(server.replays, 24, 'each retry of a lost response gets the saved one')
    await a11yAudit()
  })

  test('the chaos server without the middleware saves an order two times', async function (assert) {
    const order = new Order()
    const server = new ChaosServer({ dropEvery: 5, idempotent: false })
    const onSubmit = async (model: Order, { idempotencyKey }: SaveContext) => {
      await server.fetch('/orders', {
        method: 'POST',
        headers: { ...idempotencyHeaders(idempotencyKey), 'Content-Type': 'application/json' },
        body: JSON.stringify({ sku: model.sku, qty: model.qty }),
      })
    }

    await render(
      <template>
        <Form @model={{order}} @onSubmit={{onSubmit}} @failedSubmit={{ignore}} as |f|>
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
        </Form>
      </template>,
    )

    for (let qty = 1; qty <= 20; qty++) {
      await ui.qty.fillIn(qty)
      for (let tries = 0; tries < 5; tries++) {
        await ui.submit()
        if (ui.status === 'clean') break
      }
    }

    // 24 requests: 20 saves, then a retry for each of the 4 lost responses.
    assert.strictEqual(server.orders.length, 24, 'each lost response gives one more order')
    await a11yAudit()
  })
})
