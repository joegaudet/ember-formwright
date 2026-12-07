import { module, test } from 'qunit'
import { testElement } from '@ember-formwright/test-support'
import { setupRenderingTest } from 'test-app/tests/helpers'
import { render, click, settled, waitUntil } from '@ember/test-helpers'
import type { TOC } from '@ember/component/template-only'
import { tracked } from '@glimmer/tracking'
import {
  Form,
  FormStatus,
  FieldStatus,
  type ErrorMap,
  type FieldLayoutSignature,
  type FormState,
} from '@ember-formwright/ember'
import { TestForm } from 'test-app/tests/helpers/test-form'

class User {
  @tracked name = 'Ada'
}

class Shown {
  @tracked value = true
}

/** Shows the field's status, and which of its `is` predicates hold. */
const WithStatus: TOC<FieldLayoutSignature> = <template>
  <span data-test-field-status>{{@field.status.value}}</span>
  <span data-test-field-is>
    {{~if @field.status.isIdle "idle"~}}
    {{~if @field.status.isEditing "editing"~}}
    {{~if @field.status.isPending "pending"~}}
  </span>
  <span data-test-field-is-not>{{if @field.status.isNotIdle "busy"}}</span>
  <@parts.Label />
  <@parts.Control as |control|>{{yield control}}</@parts.Control>
</template>

module('Integration | state machines', function (hooks) {
  setupRenderingTest(hooks)

  let ui: TestForm
  hooks.beforeEach(function () {
    ui = new TestForm()
  })

  test('FormStatus is a real enum with is / isNot predicates', function (assert) {
    assert.deepEqual(
      FormStatus.values.map(s => s.value),
      ['clean', 'dirty', 'invalid', 'submitting'],
    )
    assert.true(FormStatus.Dirty.isDirty)
    assert.false(FormStatus.Dirty.isClean)
    assert.true(FormStatus.Dirty.isNotClean)
    assert.false(FormStatus.Submitting.isNotSubmitting)
    assert.strictEqual(String(FormStatus.Invalid), 'invalid', 'renders as its value')
  })

  test('f.state.status is a FormStatus member the template can ask is / isNot', async function (assert) {
    const user = new User()
    let state!: FormState<User>
    const keep = (s: FormState<User>) => void (state = s)
    let finish!: () => void
    const onSubmit = () => new Promise<void>(r => (finish = r))
    const validator = (u: User): ErrorMap<User> => (u.name ? {} : { name: ['Name is required'] })

    await render(
      <template>
        <Form @model={{user}} @validator={{validator}} @onSubmit={{onSubmit}} as |f|>
          {{keep f.state}}
          <f.Field @for="name" @label="Name" />
          <span data-test-is>
            {{~if f.state.status.isClean "clean"~}}
            {{~if f.state.status.isDirty "dirty"~}}
            {{~if f.state.status.isInvalid "invalid"~}}
            {{~if f.state.status.isSubmitting "submitting"~}}
          </span>
          <span data-test-is-not>{{if f.state.status.isNotClean "unsaved"}}</span>
          <f.Submit />
        </Form>
      </template>,
    )

    assert.strictEqual(state.status, FormStatus.Clean)
    await testElement('is').should.readAs('clean')
    await testElement('is-not').should.readAs('')

    await ui.name.fillIn('')
    assert.strictEqual(state.status, FormStatus.Dirty)
    await testElement('is-not').should.readAs('unsaved')

    await ui.submit()
    assert.strictEqual(state.status, FormStatus.Invalid)
    await testElement('is').should.readAs('invalid')

    await ui.name.fillIn('Grace')
    assert.strictEqual(state.status, FormStatus.Dirty, 'fixing the error leaves it dirty')

    void click('[data-test-fw-submit]')
    await waitUntil(() => state.status.isSubmitting)
    assert.strictEqual(state.status, FormStatus.Submitting)
    await testElement('is').should.readAs('submitting')
    assert.dom('form').hasAttribute('data-status', 'submitting', 'data-status keeps the value')
    finish()
    await settled()
    assert.strictEqual(state.status, FormStatus.Clean)
  })

  test('a failed submit keeps revalidating until saved, even after a failed save', async function (assert) {
    const user = new User()
    let fail = true
    const onSubmit = () => (fail ? Promise.reject(new Error('422')) : Promise.resolve())
    const failedSubmit = () => {}
    const validator = (u: User): ErrorMap<User> => (u.name ? {} : { name: ['Name is required'] })

    await render(
      <template>
        <Form
          @model={{user}}
          @validator={{validator}}
          @onSubmit={{onSubmit}}
          @failedSubmit={{failedSubmit}}
          as |f|
        >
          <f.Field @for="name" @label="Name" />
          <span data-test-status>{{f.state.status.value}}</span>
        </Form>
      </template>,
    )

    await ui.name.fillIn('')
    await ui.submit()
    await testElement('status').should.readAs('invalid')
    await ui.name.fillIn('Grace')
    await ui.submit()
    await testElement('status').should.readAs('dirty') // the save failed

    await ui.name.fillIn('')
    await testElement('status').should.readAs('invalid') // still revalidating on change

    fail = false
    await ui.name.fillIn('Hopper')
    await ui.submit()
    await ui.name.fillIn('')
    await testElement('status').should.readAs('dirty') // saved: no longer revalidating
  })

  test('a field with requireConfirm goes idle → pending → idle', async function (assert) {
    const user = new User()

    await render(
      <template>
        <Form @model={{user}} @requireConfirm={{true}} @layout={{WithStatus}} as |f|>
          <f.Field @for="name" @label="Name" />
          <f.Reset />
        </Form>
      </template>,
    )

    await testElement('field-status').should.readAs('idle')
    await testElement('field-is-not').should.readAs('')
    await ui.name.fillIn('Grace')
    await testElement('field-status').should.readAs('pending')
    await testElement('field-is').should.readAs('pending')
    await testElement('field-is-not').should.readAs('busy')
    await ui.name.commit()
    await testElement('field-status').should.readAs('idle')
    assert.strictEqual(user.name, 'Grace')

    await ui.name.fillIn('Hopper')
    await ui.name.cancel()
    await testElement('field-status').should.readAs('idle') // cancel

    await ui.name.fillIn('Hopper')
    await ui.reset()
    await testElement('field-status').should.readAs('idle') // a reset discards the pending value
    assert.strictEqual(FieldStatus.Idle.value, 'idle')
  })

  test('an inline field goes idle → editing, and stays editing while it holds a value', async function (assert) {
    const user = new User()

    await render(
      <template>
        <Form @model={{user}} @inline={{true}} @layout={{WithStatus}} as |f|>
          <f.Field @for="name" @label="Name" />
        </Form>
      </template>,
    )

    await testElement('field-status').should.readAs('idle')
    await ui.name.edit()
    await testElement('field-status').should.readAs('editing')
    await ui.name.fillIn('Grace')
    await testElement('field-status').should.readAs('editing') // still in the inline editor
    await ui.name.commit()
    await testElement('field-status').should.readAs('idle')
    assert.strictEqual(user.name, 'Grace')
  })

  test('a validator that throws does not wedge the next submit', async function (assert) {
    const user = new User()
    let explode = true
    let saves = 0
    const validator = (): ErrorMap<User> => {
      if (explode) throw new Error('validator bug')
      return {}
    }
    const onSubmit = () => void saves++
    let state!: FormState<User>
    const keep = (s: FormState<User>) => void (state = s)

    await render(
      <template>
        <Form @model={{user}} @validator={{validator}} @onSubmit={{onSubmit}} as |f|>
          {{keep f.state}}
          <f.Field @for="name" @label="Name" />
        </Form>
      </template>,
    )

    const warnings: unknown[] = []
    const warn = console.warn
    console.warn = (...args: unknown[]) => void warnings.push(args.join(' '))
    try {
      await ui.name.fillIn('Grace')
      await assert.rejects(state.submit(), /validator bug/)
      // Internal: a submit that throws must leave the machine idle, ready for the next one.
      const { lifecycle } = state as unknown as { lifecycle: { state: { submission: string } } }
      assert.strictEqual(String(lifecycle.state.submission), 'idle')
      explode = false
      await state.submit()
    } finally {
      console.warn = warn
    }
    assert.strictEqual(saves, 1, 'the second submit saves')
    assert.deepEqual(warnings, [], 'the machine took every event')
  })

  test('form and field state can still be read after teardown', async function (assert) {
    const user = new User()
    const shown = new Shown()
    let state!: FormState<User>
    let fieldState!: FieldLayoutSignature['Args']['field']
    const keep = (s: FormState<User>) => void (state = s)
    const keepField = (f: FieldLayoutSignature['Args']['field']) => void (fieldState = f)
    const Keeping: TOC<FieldLayoutSignature> = <template>
      {{keepField @field}}
      <@parts.Label />
      <@parts.Control as |control|>{{yield control}}</@parts.Control>
    </template>

    await render(
      <template>
        {{#if shown.value}}
          <Form @model={{user}} @layout={{Keeping}} as |f|>
            {{keep f.state}}
            <f.Field @for="name" @label="Name" />
          </Form>
        {{/if}}
      </template>,
    )
    shown.value = false
    await settled()

    assert.false(state.isSubmitting)
    assert.strictEqual(state.status, FormStatus.Clean)
    assert.strictEqual(fieldState.status, FieldStatus.Idle)
  })
})
