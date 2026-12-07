import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import DocForm, { createModel } from 'docs-app/examples/layouts-actions'
import { DocHarness } from 'docs-app/tests/harnesses/layouts-actions'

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
