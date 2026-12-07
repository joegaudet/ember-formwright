import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import SearchForm, { createModel } from 'docs-app/examples/custom-price-range'
import { SearchHarness } from 'docs-app/tests/harnesses/custom-price-range'

module('Example | custom-price-range', function (hooks) {
  setupRenderingTest(hooks)

  test('one field edits an object', async function (assert) {
    const model = createModel()
    await render(<template><SearchForm @model={{model}} /></template>)
    const search = new SearchHarness()

    await search.price.read('value').should.eql({ min: 100, max: 400 })
    await search.price.setRange(150, 300)
    assert.deepEqual(model.price, { min: 150, max: 300 })
    await a11yAudit()
  })
})
