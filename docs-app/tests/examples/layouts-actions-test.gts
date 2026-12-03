import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { click, find, render } from '@ember/test-helpers'
import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'
import DocForm, { createModel } from 'docs-app/examples/layouts-actions'

class DocHarness extends FormHarness {
  static formName = 'doc'
  @field(InputHarness) declare title: InputHarness

  /** Clicks the button in the right-hand actions group. */
  async delete(): Promise<void> {
    await click(this.element.querySelector('.fw-actions-right [data-test-fw-button]')!)
  }

  /** The example's notice after a delete. */
  get notice(): string | undefined {
    return find('[role="status"]')?.textContent?.trim()
  }
}

module('Example | layouts-actions', function (hooks) {
  setupRenderingTest(hooks)

  test('save and cancel on the left, delete on the right', async function () {
    const model = createModel()
    await render(<template><DocForm @model={{model}} /></template>)
    const doc = new DocHarness()

    await doc.title.fillIn('Annual report')
    await doc.reset()
    await doc.title.read('value').should.equal('Quarterly report') // Cancel resets

    await doc.delete()
    await doc.read('notice').should.equal('Deleted.')
    await a11yAudit()
  })
})
