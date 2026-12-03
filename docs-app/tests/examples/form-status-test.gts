import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { click, find, render } from '@ember/test-helpers'
import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'
import ProfileForm, { createModel } from 'docs-app/examples/form-status'

class ProfileHarness extends FormHarness {
  static formName = 'profile'
  @field(InputHarness) declare name: InputHarness

  /** The example's badge that shows `f.state.status`. */
  get badge(): string | undefined {
    return find('.status-badge')?.textContent?.trim()
  }

  /** The example's summary line, one for each status. */
  get summary(): string | undefined {
    return find('[data-test-summary]')?.textContent?.trim()
  }

  /** The example's note about the last save. */
  get note(): string | undefined {
    return find('.status-note')?.textContent?.trim()
  }

  /** Ticks the example's "fail the next save" box. */
  async failNextSave(): Promise<void> {
    await click(find('[data-test-fail-next]')!)
  }
}

module('Example | form-status', function (hooks) {
  setupRenderingTest(hooks)

  test('status walks clean, dirty, invalid, dirty, and back to clean', async function () {
    const model = createModel()
    await render(<template><ProfileForm @model={{model}} /></template>)
    const profile = new ProfileHarness()

    await profile.read('status').should.equal('clean')
    await profile.read('badge').should.equal('clean')
    await profile.read('summary').should.equal('Everything is saved.')

    await profile.name.fillIn('')
    await profile.read('status').should.equal('dirty')
    await profile.read('summary').should.equal('You have unsaved changes.') // status.isDirty

    await profile.submit()
    await profile.read('status').should.equal('invalid')
    await profile.name.read('errors').should.eql(['Name is required'])
    await profile.read('summary').should.equal('Fix the errors above.') // status.isInvalid

    await profile.name.fillIn('Grace')
    await profile.read('status').should.equal('dirty')

    await profile.submit()
    await profile.read('status').should.equal('clean') // saved, so the new baseline
    await profile.read('badge').should.equal('clean')
    await a11yAudit()
  })

  test('a failed save stays dirty', async function () {
    const model = createModel()
    await render(<template><ProfileForm @model={{model}} /></template>)
    const profile = new ProfileHarness()

    await profile.failNextSave()
    await profile.name.fillIn('Grace')
    await profile.submit()
    await profile.read('status').should.equal('dirty')
    await profile
      .read('note')
      .should.equal('The save failed. Your change is still here: retry or reset.')
  })
})
