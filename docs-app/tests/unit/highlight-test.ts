import { module, test } from 'qunit'
import { createGuideHighlighter, highlighter, rehypeFenceLanguages } from 'docs-app/highlight'

interface Node {
  type: string
  tagName?: string
  properties?: { className?: string[] }
  value?: string
  children?: Node[]
}

/** The tree that remark-rehype makes from one Markdown fence. */
function fence(lang: string): Node {
  return {
    type: 'root',
    children: [
      {
        type: 'element',
        tagName: 'pre',
        properties: {},
        children: [
          {
            type: 'element',
            tagName: 'code',
            properties: { className: [`language-${lang}`] },
            children: [{ type: 'text', value: 'x' }],
          },
        ],
      },
    ],
  }
}

module('Unit | highlight', function () {
  test('a page loads the grammar of a server language before Shiki colours it', async function (assert) {
    const shiki = await highlighter()
    await rehypeFenceLanguages(shiki)()(fence('go'))
    assert.true(shiki.getLoadedLanguages().includes('go'), 'Go is loaded')
    const html = shiki.codeToHtml('package main', {
      lang: 'go',
      theme: 'github-light-high-contrast',
    })
    assert.true(html.includes('<pre'), 'Shiki colours the Go code')
  })

  test('the guide colours code with the GitHub high-contrast pair', async function (assert) {
    const shiki = await highlighter()
    assert.deepEqual(shiki.getLoadedThemes().sort(), [
      'github-dark-high-contrast',
      'github-light-high-contrast',
    ])
  })

  test('a fence of a language that the guide does not know loads nothing', async function (assert) {
    const shiki = await highlighter()
    const before = shiki.getLoadedLanguages().length
    await rehypeFenceLanguages(shiki)()(fence('cobol'))
    assert.strictEqual(shiki.getLoadedLanguages().length, before)
  })

  test('the first load leaves out the grammars of the server languages', async function (assert) {
    // A new instance: a page in another test can load PHP into the shared one.
    const shiki = await createGuideHighlighter()
    assert.true(shiki.getLoadedLanguages().includes('glimmer-ts'), 'the grammars of most pages')
    assert.false(shiki.getLoadedLanguages().includes('php'), 'PHP loads only on its page')
    shiki.dispose()
  })
})
