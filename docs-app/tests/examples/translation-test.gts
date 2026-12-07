import { module, test } from 'qunit'
import { setupRenderingTest } from 'docs-app/tests/helpers'
import { a11yAudit } from 'ember-a11y-testing/test-support'
import { render } from '@ember/test-helpers'
import NoteForm, { createModel } from 'docs-app/examples/translation'
import { NoteHarness } from 'docs-app/tests/harnesses/translation'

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
