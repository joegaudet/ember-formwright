import '@harnessed-ts/should/register'
import Application from 'ember-classic/app'
import config from 'ember-classic/config/environment'
import * as QUnit from 'qunit'
import { setApplication } from '@ember/test-helpers'
import { setup } from 'qunit-dom'
import { loadTests } from 'ember-qunit/test-loader'
import { start, setupEmberOnerrorValidation } from 'ember-qunit'

setApplication(Application.create(config.APP))

setup(QUnit.assert)
setupEmberOnerrorValidation()
// `should` assertions throw when they fail, but QUnit does not count them. So a test
// that asserts only with `should` must not fail as a test with no assertions.
QUnit.hooks.afterEach(function (assert) {
  if (QUnit.config.current.assertions.length === 0) assert.expect(0)
})
loadTests()
start()
