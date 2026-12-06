// NFR-3 of the schema forms PRD: the validator makes no code from text, so it works under a
// strict Content Security Policy, and it stays small. Run after `pnpm build`.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'

const require = createRequire(import.meta.url)
const library = join(dirname(require.resolve('@cfworker/json-schema/package.json')), 'dist/esm')
const files = dir =>
  readdirSync(dir, { recursive: true })
    .filter(file => String(file).endsWith('.js'))
    .map(file => readFileSync(join(dir, String(file)), 'utf8'))
const code = [...files(new URL('../dist', import.meta.url).pathname), ...files(library)]

test('the package and its validator library use no eval and no new Function', () => {
  for (const source of code) {
    assert.doesNotMatch(source, /\beval\s*\(/)
    assert.doesNotMatch(source, /\bnew\s+Function\s*\(/)
  }
})

test('the package and its validator library are 25 kB or less, gzipped', () => {
  const size = gzipSync(code.join('\n')).length
  assert.ok(size <= 25 * 1024, `${(size / 1024).toFixed(1)} kB gzipped`)
})
