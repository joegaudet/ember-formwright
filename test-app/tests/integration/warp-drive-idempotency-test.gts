import '@warp-drive/ember/install'
import { module, test } from 'qunit'
import { setupRenderingTest } from 'test-app/tests/helpers'
import { render, waitUntil } from '@ember/test-helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { Form, IdempotencyError, type SaveContext } from '@ember-formwright/ember'
import {
  idempotencyHandler,
  idempotentAdapter,
  warpDriveAdapter,
} from '@ember-formwright/warp-drive'
import { MemoryStore, withIdempotency } from '@ember-formwright/idempotency'
import { recordIdentifierFor, type Store } from '@warp-drive/core'
import { useLegacyStore } from '@warp-drive/legacy'
import { JSONAPICache } from '@warp-drive/json-api'
import { JSONAPIAdapter } from '@warp-drive/legacy/adapter/json-api'
import { JSONAPISerializer } from '@warp-drive/legacy/serializer/json-api'
import { Model, attr } from '@warp-drive/legacy/model'
import { createRecord, serializeResources } from '@warp-drive/utilities/json-api'
import { TestForm } from 'test-app/tests/helpers/test-form'

const UUID = /^"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"$/
const TYPE = 'https://joegaudet.com/ember-formwright/guide/going-further/idempotency.md#'
const KEY_REUSED = 'This form changed since the last try. Submit again.'

function problem(name: string, status: number, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify({ type: `${TYPE}${name}`, title: name, status }), {
    status,
    headers: { 'Content-Type': 'application/problem+json', ...headers },
  })
}

class Order extends Model {
  @attr() declare sku: string
  @attr() declare qty: number | null
}

interface Sent {
  method: string
  path: string
  key: string | null
}

/**
 * A JSON:API order server in the page: the real middleware with a MemoryStore in front of a
 * handler that saves orders. `script` gives answers before the server runs, and `loseNext`
 * drops the next response after the server saved it.
 */
class OrderApi {
  sent: Sent[] = []
  orders = 0
  script: Response[] = []
  loseNext = false
  private readonly original = window.fetch

  private readonly server = withIdempotency(
    async (request: Request) => {
      const { data } = (await request.json()) as {
        data: { id?: string; attributes: Record<string, unknown> }
      }
      const id = request.method === 'POST' ? String(++this.orders) : data.id
      return new Response(
        JSON.stringify({ data: { type: 'order', id, attributes: data.attributes } }),
        {
          status: request.method === 'POST' ? 201 : 200,
          headers: { 'Content-Type': 'application/vnd.api+json' },
        },
      )
    },
    { store: new MemoryStore(), scope: () => 'test-user' },
  )

  install() {
    window.fetch = async (...[input, init]: Parameters<typeof fetch>) => {
      const request = new Request(new URL(String(input), window.location.origin), init)
      this.sent.push({
        method: request.method,
        path: new URL(request.url).pathname,
        key: request.headers.get('Idempotency-Key'),
      })
      const scripted = this.script.shift()
      if (scripted) return scripted
      const response = await this.server(request)
      if (this.loseNext) {
        this.loseNext = false
        throw new TypeError('Failed to fetch')
      }
      return response
    }
  }

  uninstall() {
    window.fetch = this.original
  }
}

const ignore = () => {}

/** The hooks of a QUnit module. */
type Hooks = Parameters<typeof setupRenderingTest>[0]

function setupLegacyStore(hooks: Hooks, { idempotent }: { idempotent: boolean }) {
  hooks.beforeEach(function () {
    this.owner.register(
      'service:store',
      useLegacyStore({ linksMode: false, legacyRequests: true, cache: JSONAPICache }),
    )
    this.owner.register('model:order', Order)
    this.owner.register(
      'adapter:application',
      idempotent ? class extends idempotentAdapter(JSONAPIAdapter) {} : JSONAPIAdapter,
    )
    this.owner.register('serializer:application', JSONAPISerializer)
  })
}

function setupRequestManagerStore(hooks: Hooks) {
  hooks.beforeEach(function () {
    const LinksModeStore = useLegacyStore({
      linksMode: true,
      cache: JSONAPICache,
      handlers: [idempotencyHandler],
    })
    // In linksMode, a debug build of WarpDrive 5.9.1 refuses adapterFor(). createRecord()
    // with no id asks for an adapter to make the id. This store has no adapter.
    class RequestManagerStore extends LinksModeStore {
      adapterFor() {
        return undefined
      }
    }
    this.owner.register('service:store', RequestManagerStore)
    this.owner.register('model:order', Order)
  })
}

function newOrder(owner: { lookup(name: string): unknown }): Order {
  const store = owner.lookup('service:store') as Store
  return store.createRecord('order', { sku: 'TBL-OAK-180', qty: 1 }) as Order
}

/**
 * The save of an app that uses the request builders: the request of the builder, with the
 * body and the key of the form.
 */
function builderSave(owner: { lookup(name: string): unknown }) {
  const store = owner.lookup('service:store') as Store
  return async (order: Order, { idempotencyKey }: SaveContext) => {
    const request = createRecord(order)
    request.headers.set('Idempotency-Key', `"${idempotencyKey}"`)
    request.body = JSON.stringify(serializeResources(store.cache, recordIdentifierFor(order)))
    await store.request(request)
  }
}

module('Unit | warpDriveAdapter save options', function () {
  test('save passes the key in adapterOptions, and makes it only when something reads it', async function (assert) {
    let made = 0
    const context: SaveContext = {
      get idempotencyKey() {
        made++
        return '8e03978e-40d5-43e8-bc93-6894a57f9324'
      },
    }
    let options: { adapterOptions: { idempotencyKey: string } } | undefined
    const record = {
      save(saveOptions: typeof options) {
        options = saveOptions
        return Promise.resolve()
      },
    }

    await warpDriveAdapter.save!(record, context)
    assert.strictEqual(made, 0, 'the save does not read the key')
    assert.strictEqual(
      options!.adapterOptions.idempotencyKey,
      '8e03978e-40d5-43e8-bc93-6894a57f9324',
    )
    assert.strictEqual(made, 1, 'a read of adapterOptions.idempotencyKey makes the key')

    await warpDriveAdapter.save!(record)
    assert.strictEqual(options, undefined, 'a save with no context calls record.save() as before')
  })
})

module('Integration | WarpDrive idempotency | legacy adapter', function (hooks) {
  setupRenderingTest(hooks)
  setupLegacyStore(hooks, { idempotent: true })

  let ui: TestForm
  let api: OrderApi
  hooks.beforeEach(function () {
    ui = new TestForm()
    api = new OrderApi()
    api.install()
  })
  hooks.afterEach(function () {
    api.uninstall()
  })

  test('a new record sends a POST with the key of the form, and an update sends a new key', async function (assert) {
    const order = newOrder(this.owner)

    await render(
      <template>
        <Form @model={{order}} @adapter={{warpDriveAdapter}} as |f|>
          <f.Errors />
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.qty.fillIn(2)
    await ui.submit()
    assert.strictEqual(api.sent[0]!.method, 'POST')
    assert.ok(UUID.test(api.sent[0]!.key!), api.sent[0]!.key!)
    assert.strictEqual(order.id, '1', 'the store has the saved record')

    await ui.qty.fillIn(3)
    await ui.submit()
    assert.deepEqual(
      [api.sent[1]!.method, api.sent[1]!.path],
      ['PATCH', '/orders/1'],
      'JSONAPIAdapter updates with PATCH',
    )
    assert.ok(UUID.test(api.sent[1]!.key!), api.sent[1]!.key!)
    assert.notStrictEqual(
      api.sent[1]!.key,
      api.sent[0]!.key,
      'each save of new data gets a new key',
    )
    await a11yAudit()
  })

  test('a retry after a lost response sends the same key and gets the saved order', async function (assert) {
    const order = newOrder(this.owner)

    await render(
      <template>
        <Form @model={{order}} @adapter={{warpDriveAdapter}} @failedSubmit={{ignore}} as |f|>
          <f.Errors />
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.qty.fillIn(2)
    api.loseNext = true
    await ui.submit()
    assert.strictEqual(order.id, null, 'the client does not know that the server saved the order')

    await ui.submit()
    assert.strictEqual(api.sent[1]!.key, api.sent[0]!.key, 'the retry sends the same key')
    assert.strictEqual(api.orders, 1, 'the server saved one order')
    assert.strictEqual(order.id, '1')
    await a11yAudit()
  })

  test('a 409 in-progress waits for Retry-After and tries again, with the Submit button busy', async function (assert) {
    const order = newOrder(this.owner)
    api.script = [problem('in-progress', 409, { 'Retry-After': '1' })]

    await render(
      <template>
        <Form @model={{order}} @adapter={{warpDriveAdapter}} as |f|>
          <f.Errors />
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.qty.fillIn(2)
    const submitted = ui.submit()
    await waitUntil(() => api.sent.length === 1)
    assert.true(ui.isSubmitting, 'the form is busy during the wait')
    await submitted

    assert.strictEqual(api.sent.length, 2, 'one retry')
    assert.strictEqual(api.sent[1]!.key, api.sent[0]!.key)
    assert.strictEqual(order.id, '1')
    assert.false(ui.isSubmitting)
    await a11yAudit()
  })

  test('a 422 key-reused becomes an IdempotencyError, and the form shows its message', async function (assert) {
    const order = newOrder(this.owner)
    const failures: unknown[] = []
    const failedSubmit = (error: unknown) => failures.push(error)
    api.script = [problem('key-reused', 422)]

    await render(
      <template>
        <Form @model={{order}} @adapter={{warpDriveAdapter}} @failedSubmit={{failedSubmit}} as |f|>
          <f.Errors />
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.qty.fillIn(2)
    await ui.submit()
    assert.deepEqual(ui.errors, [KEY_REUSED])
    assert.true(failures[0] instanceof IdempotencyError, '@failedSubmit gets the error')
    await a11yAudit()

    await ui.submit()
    assert.notStrictEqual(api.sent[1]!.key, api.sent[0]!.key, 'the next submit sends a new key')
    assert.strictEqual(order.id, '1')
  })
})

module('Integration | WarpDrive idempotency | legacy adapter without the mixin', function (hooks) {
  setupRenderingTest(hooks)
  setupLegacyStore(hooks, { idempotent: false })

  test('a save sends no Idempotency-Key header', async function (assert) {
    const api = new OrderApi()
    api.install()
    const ui = new TestForm()
    const order = newOrder(this.owner)

    await render(
      <template>
        <Form @model={{order}} @adapter={{warpDriveAdapter}} as |f|>
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.qty.fillIn(2)
    await ui.submit()
    api.uninstall()
    assert.strictEqual(api.sent[0]!.key, null)
    assert.strictEqual(order.id, '1')
    await a11yAudit()
  })
})

module('Integration | WarpDrive idempotency | request builders', function (hooks) {
  setupRenderingTest(hooks)
  setupRequestManagerStore(hooks)

  let ui: TestForm
  let api: OrderApi
  hooks.beforeEach(function () {
    ui = new TestForm()
    api = new OrderApi()
    api.install()
  })
  hooks.afterEach(function () {
    api.uninstall()
  })

  test('a save with the key of the form, and a retry after a lost response, make one order', async function (assert) {
    const order = newOrder(this.owner)
    const save = builderSave(this.owner)

    await render(
      <template>
        <Form
          @model={{order}}
          @adapter={{warpDriveAdapter}}
          @onSubmit={{save}}
          @failedSubmit={{ignore}}
          as |f|
        >
          <f.Errors />
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.qty.fillIn(2)
    api.loseNext = true
    await ui.submit()
    await ui.submit()

    assert.deepEqual(
      api.sent.map(s => s.method),
      ['POST', 'POST'],
    )
    assert.ok(UUID.test(api.sent[0]!.key!), api.sent[0]!.key!)
    assert.strictEqual(api.sent[1]!.key, api.sent[0]!.key, 'the retry sends the same key')
    assert.strictEqual(api.orders, 1)
    assert.strictEqual(order.id, '1')
    await a11yAudit()
  })

  test('idempotencyHandler waits for Retry-After after a 409, with the Submit button busy', async function (assert) {
    const order = newOrder(this.owner)
    const save = builderSave(this.owner)
    api.script = [problem('in-progress', 409, { 'Retry-After': '1' })]

    await render(
      <template>
        <Form @model={{order}} @adapter={{warpDriveAdapter}} @onSubmit={{save}} as |f|>
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.qty.fillIn(2)
    const submitted = ui.submit()
    await waitUntil(() => api.sent.length === 1)
    assert.true(ui.isSubmitting, 'the form is busy during the wait')
    await submitted

    assert.strictEqual(api.sent.length, 2, 'one retry')
    assert.strictEqual(api.sent[1]!.key, api.sent[0]!.key)
    assert.strictEqual(order.id, '1')
    await a11yAudit()
  })

  test('idempotencyHandler stops after 3 retries of a 409', async function (assert) {
    const order = newOrder(this.owner)
    const save = builderSave(this.owner)
    const failures: unknown[] = []
    const failedSubmit = (error: unknown) => failures.push(error)
    const busy = () => problem('in-progress', 409, { 'Retry-After': '1' })
    api.script = [busy(), busy(), busy(), busy()]

    await render(
      <template>
        <Form
          @model={{order}}
          @adapter={{warpDriveAdapter}}
          @onSubmit={{save}}
          @failedSubmit={{failedSubmit}}
          as |f|
        >
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.qty.fillIn(2)
    await ui.submit()

    assert.strictEqual(api.sent.length, 4, 'the first try and 3 retries')
    assert.true(failures[0] instanceof IdempotencyError)
    assert.strictEqual((failures[0] as IdempotencyError).status, 409)
    assert.strictEqual((failures[0] as IdempotencyError).retryAfter, 1)

    await ui.submit()
    assert.strictEqual(api.sent[4]!.key, api.sent[0]!.key, 'the next submit keeps the key')
    assert.strictEqual(order.id, '1', 'and saves the order')
    await a11yAudit()
  })

  test('a 422 key-reused becomes an IdempotencyError, and the form shows its message', async function (assert) {
    const order = newOrder(this.owner)
    const save = builderSave(this.owner)
    api.script = [problem('key-reused', 422)]

    await render(
      <template>
        <Form
          @model={{order}}
          @adapter={{warpDriveAdapter}}
          @onSubmit={{save}}
          @failedSubmit={{ignore}}
          as |f|
        >
          <f.Errors />
          <f.Field @for="qty" @control="number" @label="Quantity" />
          <f.Submit />
        </Form>
      </template>,
    )

    await ui.qty.fillIn(2)
    await ui.submit()
    assert.deepEqual(ui.errors, [KEY_REUSED])
    await a11yAudit()

    await ui.submit()
    assert.notStrictEqual(api.sent[1]!.key, api.sent[0]!.key, 'the next submit sends a new key')
  })
})
