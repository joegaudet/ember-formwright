import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import RsvpForm, { createModel } from 'docs-app/examples/accessibility'
import { RsvpHarness } from 'docs-app/tests/harnesses/accessibility'

module('Example | accessibility', function (hooks) {
  setupRenderingTest(hooks)

  test('a failed submit focuses the first invalid control and announces its error', async function () {
    const model = createModel()
    await render(<template><RsvpForm @model={{model}} /></template>)
    const rsvp = new RsvpHarness()

    await rsvp.submit()

    // Focus lands on the first invalid control.
    await rsvp.name.read('isFocused').should.be.true()
    await rsvp.name.controlAttribute('aria-invalid').should.equal('true')

    // The control is described by its hint and its errors, and the errors are a live region.
    await rsvp.name
      .read('descriptions')
      .should.eql(['As it appears on your ticket.', 'Please enter your name'])
    await rsvp.name.read('errorsLive').should.equal('polite')

    // A radio group is a fieldset named by its legend; the fieldset carries the description.
    await rsvp.meal.read('hasLegend').should.be.true()
    await rsvp.meal.read('label').should.equal('Meal')
    await rsvp.meal.read('descriptions').should.eql(['Please pick a meal'])
    await rsvp.meal.read('errors').should.eql(['Please pick a meal'])
    await rsvp.meal.read('invalidRadios').should.not.include('false')
    await a11yAudit()
  })
})
