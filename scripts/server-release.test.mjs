// Checks on the release of the server packages of other languages (WI-14 of the plan): run with
// `node --test scripts/*.test.mjs`. The gem and the PyPI package publish through release.yml of
// the Workbench release kit; release-servers.yml publishes the other languages.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { PACKAGES, parseTag, versionOf } from './server-release.mjs'

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

describe('parseTag', () => {
  it('reads the language and the version of a tag', () => {
    assert.deepEqual(parseTag('java/v0.1.0'), { language: 'java', version: '0.1.0' })
    assert.deepEqual(parseTag('dotnet/v1.2.3-rc.1'), { language: 'dotnet', version: '1.2.3-rc.1' })
  })

  it('reads the tag of the Go module, which Go names after its folder', () => {
    assert.deepEqual(parseTag('go/idempotency/v0.1.0'), { language: 'go', version: '0.1.0' })
  })

  it('refuses a tag that is not a release of a server package', () => {
    assert.throws(() => parseTag('v4.0.0'), /not a release tag/)
    assert.throws(() => parseTag('cobol/v1.0.0'), /not a release tag/)
    assert.throws(() => parseTag('java/1.0.0'), /not a release tag/)
  })

  it('refuses the tags of Ruby and Python: release.yml publishes them on the v* tag', () => {
    assert.throws(() => parseTag('ruby/v0.1.0'), /not a release tag/)
    assert.throws(() => parseTag('python/v0.1.0'), /not a release tag/)
  })
})

describe('versionOf', () => {
  for (const language of ['java', 'dotnet']) {
    it(`${language}: reads the version from the files of the package`, () => {
      assert.match(versionOf(language), /^\d+\.\d+\.\d+/)
    })
  }

  for (const language of ['php', 'go']) {
    it(`${language}: has no version in its files, because the tag is the version`, () => {
      assert.equal(versionOf(language), null)
    })
  }
})

describe('the PHP packages', () => {
  it('require the version of the core package that the release gives', () => {
    for (const name of ['laravel', 'symfony']) {
      const json = JSON.parse(read(`php/formwright-idempotency-${name}/composer.json`))
      assert.equal(json.require['formwright/idempotency'], '^0.1')
    }
  })
})

describe('the release workflow', () => {
  const workflow = read('.github/workflows/release-servers.yml')

  it('runs on the tag of each language, and not on the tags of the npm packages', () => {
    for (const tag of Object.values(PACKAGES).map(entry => entry.tag)) {
      assert.match(workflow, new RegExp(`- '${tag.replace('.', '\\.')}v\\*'`))
    }
    assert.doesNotMatch(workflow, /- 'v\*'/)
  })

  it('checks the tag before each publish job', () => {
    assert.match(workflow, /node scripts\/server-release\.mjs check "\$GITHUB_REF_NAME"/)
  })
})

describe('the release kit', () => {
  const config = JSON.parse(read('release-kit.json'))

  it('publishes the gem and the PyPI package, from the folders that build them', () => {
    assert.deepEqual(config.rubygems, [
      { dir: 'ruby/formwright-idempotency', name: 'formwright-idempotency' },
    ])
    assert.deepEqual(config.pypi, [
      { dir: 'python/formwright-idempotency', name: 'formwright-idempotency' },
    ])
    assert.match(
      read('ruby/formwright-idempotency/formwright-idempotency.gemspec'),
      /\.name\s*=\s*"formwright-idempotency"/,
    )
    assert.match(
      read('python/formwright-idempotency/pyproject.toml'),
      /^name = "formwright-idempotency"$/m,
    )
  })
})
