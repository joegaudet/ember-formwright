import '@harnessed-ts/should/register'
import Application from 'docs-app/app'
import config from 'docs-app/config/environment'
import * as QUnit from 'qunit'
import { setApplication } from '@ember/test-helpers'
import { setup } from 'qunit-dom'
import { start as qunitStart, setupEmberOnerrorValidation } from 'ember-qunit'

export function start() {
  setApplication(Application.create(config.APP))
  setup(QUnit.assert)
  setupEmberOnerrorValidation()
  // `should` assertions throw when they fail, but QUnit does not count them. So a test
  // that asserts only with `should` must not fail as a test with no assertions.
  QUnit.hooks.afterEach(function (assert) {
    if (QUnit.config.current.assertions.length === 0) assert.expect(0)
  })
  qunitStart()
}
