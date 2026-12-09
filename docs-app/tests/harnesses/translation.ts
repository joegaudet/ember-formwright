import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'
import { RichTextHarness } from '@ember-formwright/tiptap/test-support'

export class NoteHarness extends FormHarness {
  static formName = 'note'
  @field(InputHarness) declare title: InputHarness
  @field(RichTextHarness) declare body: RichTextHarness

  // The built-in buttons and the toolbar, read the way a user or a screen reader gets them.
  get submitText() {
    return this.element.querySelector('[data-test-fw-submit]')?.textContent?.trim()
  }
  get resetText() {
    return this.element.querySelector('[data-test-fw-reset]')?.textContent?.trim()
  }
  get toolbarLabel() {
    return this.element.querySelector('[role="toolbar"]')?.getAttribute('aria-label')
  }
  get boldLabel() {
    return this.element.querySelector('[data-test-fw-tool="bold"]')?.getAttribute('aria-label')
  }
  get commitLabel() {
    return this.element.querySelector('[data-test-fw-commit]')?.getAttribute('aria-label')
  }
  get cancelLabel() {
    return this.element.querySelector('[data-test-fw-cancel]')?.getAttribute('aria-label')
  }
}
