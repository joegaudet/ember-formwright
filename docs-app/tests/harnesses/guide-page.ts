import { getRootElement } from '@ember/test-helpers'
import { PartHarness } from '@ember-formwright/test-support'

const page = () => getRootElement() as Element

/** One page of the guide: its title, its error, its headings and its examples. */
export class GuidePageHarness extends PartHarness {
  constructor() {
    super(page, '.guide-main')
  }

  /** The `<h1>` of the page. */
  get title(): PartHarness {
    return new PartHarness(page, '.guide-prose h1')
  }

  /** The error that the page shows when its file does not load, if any. */
  async error(): Promise<string | undefined> {
    return page().querySelector('.guide-error')?.textContent?.trim()
  }

  /** The start of the text of the page, to show in the message of a failed test. */
  async summary(): Promise<string> {
    return (page().querySelector('.guide-main')?.textContent ?? '')
      .replace(/\s+/g, ' ')
      .slice(0, 600)
  }

  /** The ids of the `<h2>` headings that have no anchor link to themselves. */
  async unlinkedHeadings(): Promise<string[]> {
    return [...page().querySelectorAll('.guide-prose h2[id]')]
      .filter(h => h.querySelector('a.heading-anchor')?.getAttribute('href') !== `#${h.id}`)
      .map(h => h.id)
  }

  /** The code samples of the prose (not of an `<Example>`) that have no copy button. */
  async codeWithoutCopy(): Promise<string[]> {
    return [...page().querySelectorAll('.guide-prose pre')]
      .filter(pre => !pre.closest('.example') && !pre.querySelector('.code-copy'))
      .map(pre => (pre.textContent ?? '').trim().slice(0, 60))
  }

  /** The names of the `<Example>` blocks that did not find their file. */
  async examplesWithoutPreview(): Promise<string[]> {
    return [...page().querySelectorAll('[data-test-example]')]
      .filter(example => !example.querySelector('.example-preview'))
      .map(example => example.getAttribute('data-test-example')!)
  }

  /** The `<h3>` with this id. */
  section(id: string): PartHarness {
    return new PartHarness(page, `.guide-prose h3[id="${id}"]`)
  }
}
