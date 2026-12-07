import { module, test } from 'qunit'
import { setupRenderingTest } from 'test-app/tests/helpers'
import { render } from '@ember/test-helpers'
import { ComponentHarness } from '@harnessed-ts/core'
import { Form } from '@ember-formwright/ember'
import {
  CheckboxGroupHarness,
  FieldHarness,
  FormHarness,
  InputHarness,
  RadioHarness,
  field,
  form,
  testElement,
} from '@ember-formwright/test-support'

class CompanyForm extends FormHarness {
  @field(InputHarness) declare name: InputHarness
}

class UserForm extends FormHarness {
  static formName = 'user'
  @field(InputHarness) declare name: InputHarness
  @field(InputHarness) declare missing: InputHarness
  @form(CompanyForm) declare company: CompanyForm
}

const validator = (model: { name: string }) => (model.name ? {} : { name: ['Required'] })

module('Integration | test-support on Harnessed', function (hooks) {
  setupRenderingTest(hooks)

  hooks.beforeEach(async function () {
    const user = { name: 'Ada', company: { name: 'Analytical Engines' } }
    await render(
      <template>
        <Form @model={{user}} @name="user" @validator={{validator}} as |f|>
          <f.Field @for="name" @label="Your name" @hint="As on your passport" @required={{true}} />
          <f.Form @model={{user.company}} @name="company" as |c|>
            <c.Field @for="name" @label="Company name" />
          </f.Form>
        </Form>
      </template>,
    )
  })

  test('form and field harnesses are Harnessed component harnesses', function (assert) {
    const user = new UserForm()
    assert.true(user instanceof ComponentHarness)
    assert.true(user.name instanceof ComponentHarness)
  })

  test('should asserts on a form, a nested form and a field', async function () {
    const user = new UserForm()
    await user.should.not.be.absent()
    await new FormHarness('nope').should.be.absent()
    await user.company.should.not.be.absent()
    await user.company.name.should.not.be.absent()
    await user.missing.should.be.absent()
    await new FormHarness('nope').field('name', InputHarness).should.be.absent()
    await user.name.should.readAs(/Your name/)
  })

  test('read() gives every getter a should', async function (assert) {
    const user = new UserForm()
    await user.name.read('value').should.equal('Ada')
    await user.name.read('hint').should.equal('As on your passport')
    await user.name.read('isRequired').should.be.true()
    await user.company.name.read('label').should.equal('Company name')
    await user.read('status').should.equal('clean')

    await user.name.fillIn('')
    await user.submit()
    await user.name.read('errors').should.eql(['Required'])
    await assert.rejects(
      user.name.read('value').should.equal('Grace') as Promise<void>,
      /to equal "Grace", but it was ""/,
    )
  })

  test('a harness addresses one element: nth(0) is itself, other indexes throw', async function (assert) {
    const user = new UserForm()
    assert.strictEqual(user.nth(0), user)
    assert.strictEqual(user.first(), user)
    assert.throws(() => user.nth(1), /addresses one form/)
    assert.throws(() => user.name.nth(1), /addresses one field/)
    assert.strictEqual((await user.all()).length, 1)
    assert.strictEqual((await new FormHarness('nope').all()).length, 0)
  })

  test('field readers for focus, control attributes, options, legends and counts', async function () {
    const model = { bio: 'Hello', email: '', size: 'm', toppings: ['basil'] }
    const SIZES = ['s', 'm']
    const TOPPINGS = ['basil', 'olives']
    await render(
      <template>
        <Form @model={{model}} @name="extra" as |f|>
          <f.Field
            @for="bio"
            @control="textarea"
            @label="Bio"
            @hint="About you"
            @maxLength={{200}}
            @showCount={{true}}
          />
          <f.Field @for="email" @control="email" @label="Email" />
          <f.Field @for="size" @control="radio" @label="Size" @options={{SIZES}} />
          <f.Field
            @for="toppings"
            @control="checkbox-group"
            @label="Toppings"
            @options={{TOPPINGS}}
            @max={{1}}
          />
        </Form>
      </template>,
    )
    const extra = new ExtraForm()
    await extra.email.read('isFocused').should.be.false()
    await extra.email.control.focus()
    await extra.email.read('isFocused').should.be.true()
    await extra.email.controlAttribute('type').should.equal('email')
    await extra.bio.read('characterCount').should.equal('5 / 200')
    await extra.size.read('hasLegend').should.be.true()
    await extra.bio.read('descriptions').should.include('About you')
    await extra.email.read('hasLegend').should.be.false()
    await extra.toppings.isOptionDisabled('olives').should.be.true()
    await extra.toppings.isOptionDisabled('basil').should.be.false()
  })

  test('part() finds a data-test-fw part of a form or a field, and testElement() a part of the page', async function () {
    const model = { name: 'Ada' }
    await render(
      <template>
        <Form @model={{model}} @name="parts" @requireConfirm={{true}} as |f|>
          <f.Field @for="name" @label="Name" />
          <f.Submit />
        </Form>
        <output data-test-probe="a" class="probe on">Probe</output>
      </template>,
    )
    const parts = new FormHarness('parts')
    const name = parts.field('name', InputHarness)
    await parts.part('submit').should.readAs('Submit')
    await name.part('label').should.readAs(/Name/)
    await name.part('commit').should.be.absent()
    await name.fillIn('Grace')
    await name.part('commit').should.not.be.absent()
    await name.part('commit').attribute('aria-label').should.equal('Apply')
    await testElement('probe').should.readAs('Probe')
    await testElement('probe', 'a').hasClass('on').should.be.true()
    await testElement('probe', 'b').should.be.absent()
    await testElement('probe').isFocused().should.be.false()
    await testElement('probe').tagName().should.equal('output')
  })

  test('attribute(), legend, hasControl and popover read a form and a field', async function () {
    const model = { name: 'Ada', address: { city: 'Delft' } }
    await render(
      <template>
        <Form @model={{model}} @name="more" @inline={{true}} @callout={{true}} as |f|>
          <f.Field @for="name" @label="Name" />
          <f.Form @model={{model.address}} @name="address" @legend="Address" as |a|>
            <a.Field @for="city" @label="City" />
          </f.Form>
        </Form>
      </template>,
    )
    const more = new FormHarness('more')
    const name = more.field('name', InputHarness)
    const address = more.form('address')
    await more.attribute('data-status').should.equal('clean')
    await address.read('legend').should.equal('Address')
    await address
      .field('city', InputHarness)
      .attribute('data-test-fw-path')
      .should.equal('more.address.city')
    await name.read('hasControl').should.be.false()
    await name.popover.should.be.absent()
    await name.edit()
    await name.read('hasControl').should.be.true()
    await name.popover.should.not.be.absent()
  })

  test('read() calls a method with its arguments', async function () {
    await new ProbeForm('user').probe.read('echo', 'hi').should.equal('hi!')
  })
})

class ExtraForm extends FormHarness {
  static formName = 'extra'
  @field(InputHarness) declare bio: InputHarness
  @field(InputHarness) declare email: InputHarness
  @field(RadioHarness) declare size: RadioHarness
  @field(CheckboxGroupHarness) declare toppings: CheckboxGroupHarness
}

class ProbeHarness extends FieldHarness {
  echo(text: string): string {
    return `${text}!`
  }
}

class ProbeForm extends FormHarness {
  @field(ProbeHarness, 'name') declare probe: ProbeHarness
}
