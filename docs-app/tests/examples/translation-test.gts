import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import { FormHarness, InputHarness, field } from '@ember-formwright/test-support'
import { RichTextHarness } from '@ember-formwright/tiptap/test-support'
import NoteForm, { createModel } from 'docs-app/examples/translation'

class NoteHarness extends FormHarness {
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

module('Example | translation', function (hooks) {
  setupRenderingTest(hooks)

  test('arguments name the built-in buttons', async function () {
    const model = createModel()
    await render(<template><NoteForm @model={{model}} /></template>)
    const note = new NoteHarness()

    await note.read('submitText').should.equal('Guardar')
    await note.read('resetText').should.equal('Repor')
    await note.read('toolbarLabel').should.equal('Formatação')
    await note.read('boldLabel').should.equal('Negrito')

    await note.title.fillIn('Notas')
    await note.read('commitLabel').should.equal('Aplicar')
    await note.read('cancelLabel').should.equal('Cancelar')
    await a11yAudit()
  })
})
