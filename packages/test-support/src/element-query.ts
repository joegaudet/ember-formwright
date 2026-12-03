import {
  blur,
  click,
  fillIn,
  focus,
  select,
  triggerEvent,
  triggerKeyEvent,
  waitUntil,
} from '@ember/test-helpers'
import { Query, testId, type BoundingBox, type Selector, type WaitState } from '@harnessed-ts/core'

/**
 * A Harnessed `Query` for the one element a Formwright harness finds itself. Harnessed
 * selectors cannot express `[data-test-fw-field="a.b"]` inside a given form, so `self`
 * on a form or field harness is this query. It matches zero or one element.
 */
export class ElementQuery extends Query {
  private readonly lookup: () => Element | undefined
  private readonly description: string

  constructor(lookup: () => Element | undefined, description: string) {
    // Not read: `lookup` finds the element. The base class wants a selector.
    super([], testId(description))
    this.lookup = lookup
    this.description = description
  }

  private get el(): HTMLElement {
    const el = this.lookup()
    if (!el) throw new Error(`Formwright harness: no ${this.description} found`)
    return el as HTMLElement
  }

  async click(): Promise<void> {
    await click(this.el)
  }
  async fill(value: string): Promise<void> {
    await fillIn(this.el, value)
  }
  async clear(): Promise<void> {
    await fillIn(this.el, '')
  }
  async check(): Promise<void> {
    if (!(await this.isChecked())) await click(this.el)
  }
  async uncheck(): Promise<void> {
    if (await this.isChecked()) await click(this.el)
  }
  async selectOption(value: string | string[]): Promise<void> {
    await select(this.el, value)
  }
  async hover(): Promise<void> {
    await triggerEvent(this.el, 'mouseenter')
    await triggerEvent(this.el, 'mouseover')
  }
  async focus(): Promise<void> {
    await focus(this.el)
  }
  async blur(): Promise<void> {
    await blur(this.el)
  }
  async press(key: string): Promise<void> {
    await triggerKeyEvent(this.el, 'keydown', key)
    await triggerKeyEvent(this.el, 'keyup', key)
  }
  async upload(files: File | File[]): Promise<void> {
    await triggerEvent(this.el, 'change', { files: [files].flat() })
  }

  async text(): Promise<string> {
    return this.el.textContent?.replace(/\s+/g, ' ').trim() ?? ''
  }
  async inputValue(): Promise<string> {
    return (this.el as HTMLInputElement).value ?? ''
  }
  async attribute(name: string): Promise<string | null> {
    return this.el.getAttribute(name)
  }
  async isVisible(): Promise<boolean> {
    const el = this.lookup()
    return Boolean(el && (el as HTMLElement).checkVisibility?.())
  }
  async isEnabled(): Promise<boolean> {
    return !(this.el as HTMLInputElement).disabled
  }
  async isChecked(): Promise<boolean> {
    return Boolean((this.el as HTMLInputElement).checked)
  }
  async selectedOptions(): Promise<string[]> {
    return [...((this.el as HTMLSelectElement).selectedOptions ?? [])].map(o => o.value)
  }
  async boundingBox(): Promise<BoundingBox> {
    const { x, y, width, height } = this.el.getBoundingClientRect()
    return { x, y, width, height }
  }
  async waitFor(state: WaitState): Promise<void> {
    await waitUntil(async () => (await this.isVisible()) === (state === 'visible'))
  }
  async count(): Promise<number> {
    return this.lookup() ? 1 : 0
  }

  override nth(index: number): Query {
    return index === 0 ? this : this.clone(this.selector)
  }

  protected clone(_selector: Selector): Query {
    throw new Error(`Formwright harness: ${this.description} is one element; it has no nth()`)
  }
}
