// The shared Ember Workbench footer is current on each page: the landing page and the guide.
// Run with `node --test scripts/*.test.mjs`. To fix a failure, run
// `node scripts/workbench-footer/footer.mjs`.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import { check } from './workbench-footer/footer.mjs'

const root = fileURLToPath(new URL('..', import.meta.url))

describe('Ember Workbench footer', () => {
  it('is current on each page', () => {
    assert.deepEqual(check(root), [])
  })
})
