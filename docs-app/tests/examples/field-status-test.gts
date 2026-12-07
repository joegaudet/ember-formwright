import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import AccountForm, { createModel } from 'docs-app/examples/field-status'
import { AccountHarness } from 'docs-app/tests/harnesses/field-status'

module('Example | field-status', function (hooks) {
  setupRenderingTest(hooks)

  test('a field goes idle, pending while it holds a value, then idle again', async function (assert) {
    const model = createModel()
    await render(<template><AccountForm @model={{model}} /></template>)
    const account = new AccountHarness()

    await account.read('badge').should.equal('idle')

    await account.username.fillIn('countess')
    await account.read('badge').should.equal('pending')
    await account.read('statusLine').should.include('press Enter or ✓ to apply it') // status.isPending

    await account.username.commit()
    await account.read('badge').should.equal('idle')
    assert.strictEqual(model.username, 'countess')
    await a11yAudit()
  })
})
