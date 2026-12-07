import { describe, test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { install } from '../src/index.ts'

const SCOPE = '@ember-formwright'
const GUIDE = 'https://ember-workbench.dev/ember-formwright/guide/'
const root = fileURLToPath(new URL('../../..', import.meta.url))
const assets = fileURLToPath(new URL('../assets', import.meta.url))

/** True when the guide has the page of a link (`building-forms/lists.md`). */
const guidePage = (page: string) => existsSync(join(root, 'docs-app/app/templates', page))

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? files(join(dir, e.name)) : [join(dir, e.name)],
  )
const skills = readdirSync(join(assets, 'skills'))
const read = (skill: string) => readFileSync(join(assets, 'skills', skill, 'SKILL.md'), 'utf8')
const all = files(assets)
  .map(f => readFileSync(f, 'utf8'))
  .join('\n')

/** The directory of each package of the repo, by its name. */
const packages = new Map(
  readdirSync(join(root, 'packages')).map(dir => {
    const pkg = JSON.parse(readFileSync(join(root, 'packages', dir, 'package.json'), 'utf8')) as {
      name: string
    }
    return [pkg.name, dir]
  }),
)

/** The source files of a package, as one text. */
const source = (dir: string) =>
  files(join(root, 'packages', dir, 'src'))
    .filter(f => /\.g?[jt]s$/.test(f))
    .map(f => readFileSync(f, 'utf8'))
    .join('\n')

/** True when the source has an export that names `name`. */
const exported = (text: string, name: string) =>
  new RegExp(
    `export\\s+(?:declare\\s+)?(?:default\\s+)?(?:abstract\\s+)?(?:async\\s+)?(?:function\\*?|class|const|let|interface|type|enum)\\s+${name}\\b`,
  ).test(text) || new RegExp(`export\\s+(?:type\\s+)?\\{[^}]*\\b${name}\\b[^}]*\\}`).test(text)

describe('install', () => {
  test('writes each shipped file into .claude, and reports what it wrote', () => {
    const repo = mkdtempSync(join(tmpdir(), 'skills-'))
    const written = install(repo).map(f => relative(repo, f))
    assert.deepEqual(
      written.sort(),
      files(assets)
        .map(f => join('.claude', relative(assets, f)))
        .sort(),
    )
    for (const f of written) assert.ok(existsSync(join(repo, f)), f)
  })

  test('--dry-run writes nothing', () => {
    const repo = mkdtempSync(join(tmpdir(), 'skills-'))
    assert.ok(install(repo, { dryRun: true }).length > 0)
    assert.equal(existsSync(join(repo, '.claude')), false)
  })
})

describe('each skill', () => {
  for (const skill of skills) {
    test(`${skill} has valid front matter`, () => {
      const match = /^---\nname: ([^\n]+)\ndescription: ([^\n]+)\n---\n/.exec(read(skill))
      assert.ok(match, skill)
      const [, name = '', description = ''] = match
      assert.equal(name, skill)
      assert.ok(description.length <= 1024)
      assert.match(description, /\bUse when\b/)
    })
  }
})

describe('the shipped text', () => {
  test('names only packages that exist', () => {
    const named = [...all.matchAll(new RegExp(`${SCOPE}/([a-z][a-z0-9-]*)`, 'g'))]
    assert.ok(named.length > 3)
    for (const [text] of named) assert.ok(packages.has(text), text)
  })

  test('imports only names that the package exports', () => {
    const imports = [
      ...all.matchAll(
        new RegExp(`import\\s+(?:type\\s+)?\\{([^}]+)\\}\\s+from\\s+'(${SCOPE}/[\\w-]+)'`, 'g'),
      ),
    ]
    assert.ok(imports.length > 1)
    for (const [, names = '', name = ''] of imports) {
      const dir = packages.get(name)
      assert.ok(dir, name)
      const text = source(dir)
      for (const raw of names.split(',')) {
        const id = raw.replace(/^\s*type\s+/, '').trim()
        if (id) assert.ok(exported(text, id), `${id} from ${name}`)
      }
    }
  })

  test('links only to guide pages that exist', () => {
    assert.ok(all.includes(GUIDE))
    const pages = [
      ...all.matchAll(new RegExp(`${GUIDE.replace(/[.\\/]/g, '\\$&')}([\\w/-]+\\.md)`, 'g')),
    ]
    assert.ok(pages.length > 0)
    for (const [url, page = ''] of pages) assert.ok(guidePage(page), url)
  })

  test('teaches the Workbench rules: harness tests with should, Joinery UI, Real Enums', () => {
    for (const text of ['.should.', '@harnessed-ts/should', '@ember-joinery/', '@real-enums/core'])
      assert.ok(all.includes(text), text)
  })

  test('has no assertion other than the matchers, and no suppression', () => {
    assert.doesNotMatch(all, /\bassert\.|\bexpect\(|@ts-ignore|@ts-expect-error|eslint-disable/)
  })
})
