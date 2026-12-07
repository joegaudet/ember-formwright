import '@harnessed-ts/should/register'
import Application from 'docs-app/app'
import config from 'docs-app/config/environment'
import * as QUnit from 'qunit'
import { setApplication } from '@ember/test-helpers'
import { setup } from 'qunit-dom'
import { configure } from '@harnessed-ts/core'
import { start as qunitStart, setupEmberOnerrorValidation } from 'ember-qunit'

// `testId('x')` finds `data-test-x`, as in the Scribe harnesses (the guide palette test).
configure({ testIdAttribute: 'data-test-*' })

export function start() {
  setApplication(Application.create(config.APP))
  setup(QUnit.assert)
  setupEmberOnerrorValidation()
  // shortcut: @harnessed-ts/should does not report to QUnit yet; remove when harnessed ships the QUnit reporter
  QUnit.hooks.afterEach(function (assert) {
    if (QUnit.config.current.assertions.length === 0) assert.expect(0)
  })
  qunitStart()
}
