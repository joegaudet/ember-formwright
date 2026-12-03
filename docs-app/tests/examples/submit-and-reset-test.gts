import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { find, render, settled } from '@ember/test-helpers'
import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'
import ProfileForm, { createModel } from 'docs-app/examples/submit-and-reset'

class ProfileHarness extends FormHarness {
  static formName = 'profile'
  @field(InputHarness) declare displayName: InputHarness
  @field(InputHarness) declare bio: InputHarness

  /** The example's save message, below the form. */
  get saveMessage(): string | undefined {
    return find('.status')?.textContent?.replace(/\s+/g, ' ').trim()
  }
}

module('Example | submit-and-reset', function (hooks) {
  setupRenderingTest(hooks)

  test('saves, then resets to the last saved values', async function () {
    const model = createModel()
    await render(<template><ProfileForm @model={{model}} /></template>)
    const profile = new ProfileHarness()

    await profile.displayName.fillIn('Ada King')
    await profile.read('isDirty').should.be.true()
    await profile.read('saveMessage').should.equal('You have unsaved changes.')

    await profile.submit()
    await profile.read('isDirty').should.be.false()
    await profile.read('saveMessage').should.include('Saved at')

    await profile.bio.fillIn('Something else')
    await profile.reset()
    // Reset goes back to the saved values.
    await profile.bio.read('value').should.equal('Wrote the first program.')
    await profile.displayName.read('value').should.equal('Ada King')
    await settled()
    await a11yAudit()
  })
})
