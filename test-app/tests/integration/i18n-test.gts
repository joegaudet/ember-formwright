import { module, test } from 'qunit'
import { setupRenderingTest } from 'test-app/tests/helpers'
import { render, getRootElement, settled } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import { Form, type Message, type Translator } from '@ember-formwright/ember'
import {
  FormHarness,
  InputHarness,
  field,
  registerTranslator,
  pseudoTranslator,
  testElement,
} from '@ember-formwright/test-support'
import { registerFileUploadControls } from '@ember-formwright/file-upload'
import { FileUploadHarness } from '@ember-formwright/file-upload/test-support'
import { registerTiptapControl } from '@ember-formwright/tiptap'
import { RichTextHarness } from '@ember-formwright/tiptap/test-support'
import { DatePickerHarness } from '@ember-formwright/power-calendar/test-support'
import { registerPowerCalendarControls } from '@ember-formwright/power-calendar'

registerFileUploadControls()
registerTiptapControl()
registerPowerCalendarControls()

class Model {
  @tracked name = 'Ada'
  @tracked resume: { name: string } | null = { name: '«cv.pdf»' }
  @tracked attachments: File[] = []
  @tracked body = ''
  @tracked departure: string | null = null
}

class TestForm extends FormHarness {
  @field(InputHarness) declare name: InputHarness
  @field(RichTextHarness) declare body: RichTextHarness
  @field(DatePickerHarness) declare departure: DatePickerHarness
  @field(FileUploadHarness) declare resume: FileUploadHarness
  @field(FileUploadHarness) declare attachments: FileUploadHarness
}

const pdf = (name: string) => new File([new Uint8Array(10)], name, { type: 'application/pdf' })
const exe = (name: string) => new File([new Uint8Array(10)], name, { type: 'application/x-exe' })

/** The user's own data, which no translator touches: sizes and the `@accept` list. */
const OWN_DATA = '.fw-file-size, .fw-dropzone-accept'

/**
 * Every string a person sees or hears in `root`: text nodes (not hidden, not inside an element
 * that its own aria-label names), and aria-label, title and placeholder attributes.
 */
function visibleStrings(root: Node): string[] {
  const strings: string[] = []
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node instanceof Element) {
      for (const name of ['aria-label', 'title', 'placeholder', 'aria-placeholder']) {
        const value = node.getAttribute(name)
        if (value?.trim()) strings.push(value)
      }
      continue
    }
    const text = node.textContent?.trim()
    const parent = node.parentElement
    if (!text || !parent) continue
    if (parent.closest('[aria-hidden="true"], [aria-label], style, script')) continue
    if (parent.closest(OWN_DATA)) continue
    strings.push(text)
  }
  return strings
}

/** The test's own data is in «» (file names keep their extension); translated is in ⟦⟧. */
const isTestData = (s: string) => /^«[^«»]*»(\.\w+)?$/.test(s)
const isTranslated = (s: string) => s.startsWith('⟦') && s.endsWith('⟧')

/** The strings that skipped the translator. */
const untranslated = () =>
  visibleStrings(getRootElement()).filter(s => !isTestData(s) && !isTranslated(s))

class SwitchableTranslator implements Translator {
  @tracked locale = 'en'
  t(message: Message, values?: Record<string, unknown>): string {
    return this.locale === 'fr' ? `fr:${message.id}` : pseudoTranslator.t(message, values)
  }
}

module('Integration | i18n', function (hooks) {
  setupRenderingTest(hooks)

  test('a pseudo-locale translator wraps every built-in string', async function (assert) {
    registerTranslator(pseudoTranslator)
    const model = new Model()
    let fail: (reason?: unknown) => void = () => {}
    const upload = () =>
      new Promise((_resolve, reject) => {
        fail = reject
      })
    const ui = new TestForm()

    await render(
      <template>
        <Form @model={{model}} @requireConfirm={{true}} as |f|>
          <f.Field @for="name" @label="«Name»" />
          <f.Field @for="resume" @control="file" @label="«Résumé»" @optionLabel="name" />
          <f.Field @for="attachments" @control="files" @label="«Files»" as |field|>
            <field.Control @accept=".pdf" @upload={{upload}} />
          </f.Field>
          <f.Field @for="body" @control="rich-text" @label="«Body»" @placeholder="«Write»" />
          <f.Field
            @for="departure"
            @control="date-picker"
            @label="«Departure»"
            @placeholder="«Pick»"
          />
          <f.Submit />
          <f.Reset />
        </Form>
      </template>,
    )
    await ui.name.fillIn('«Grace»')
    await ui.name.part('commit').should.not.be.absent() // the confirm buttons are shown
    await ui.attachments.dragEnter()
    await ui.attachments.read('isDragging').should.be.true()
    assert.deepEqual(
      untranslated(),
      [],
      'while dragging: every built-in string goes through the translator',
    )

    await ui.attachments.dragLeave()
    await ui.attachments.drop(exe('«setup».exe'))
    await testElement('fw-file-rejected').should.not.be.absent()
    await ui.attachments.select(pdf('«a».pdf'))
    await ui.attachments.read('progressLabel').should.not.be.undefined() // an upload is in flight
    assert.deepEqual(
      untranslated(),
      [],
      'uploading: every built-in string goes through the translator',
    )

    fail(undefined)
    await ui.attachments.waitForUploads()
    await testElement('fw-retry').should.not.be.absent() // the upload failed
    assert.deepEqual(
      untranslated(),
      [],
      'failed upload: every built-in string goes through the translator',
    )
  })

  test('the translator follows a tracked locale', async function () {
    const translator = new SwitchableTranslator()
    registerTranslator(translator)
    const model = new Model()
    await render(
      <template>
        <Form @model={{model}} as |f|>
          <f.Field @for="body" @control="rich-text" @label="Body" />
          <f.Submit />
        </Form>
      </template>,
    )
    await testElement('fw-submit').should.readAs('⟦Śũƀɱĩţ⟧')
    translator.locale = 'fr'
    await settled()
    await testElement('fw-submit').should.readAs('fr:formwright.form.submit')
    await testElement('fw-tool', 'bold')
      .attribute('aria-label')
      .should.equal('fr:formwright.richText.bold')
  })

  test('an explicit argument wins over the translator', async function (assert) {
    registerTranslator(pseudoTranslator)
    const model = new Model()
    const ui = new TestForm()
    const removeLabel = (name: string) => `Delete ${name}`
    const rejectedLabel = (names: string) => `Nope: ${names}`
    const uploadingLabel = (name: string) => `Sending ${name}`
    let fail: (reason?: unknown) => void = () => {}
    const upload = () =>
      new Promise((_resolve, reject) => {
        fail = reject
      })
    const toolLabels = { bold: 'Strong', 'heading-2': 'Title' }

    await render(
      <template>
        <Form @model={{model}} @requireConfirm={{true}} as |f|>
          <f.Field @for="name" @label="Name" @applyLabel="Keep" @cancelLabel="Undo" />
          <f.Field @for="resume" @control="file" @label="Résumé" @optionLabel="name" as |field|>
            <field.Control @prompt="Pick one" @removeLabel={{removeLabel}} />
          </f.Field>
          <f.Field @for="attachments" @control="files" @label="Files" as |field|>
            <field.Control
              @accept=".pdf"
              @upload={{upload}}
              @dropLabel="Let go"
              @dropHint="or drag it in"
              @rejectedLabel={{rejectedLabel}}
              @uploadingLabel={{uploadingLabel}}
              @retryLabel="Again"
            />
          </f.Field>
          <f.Field @for="body" @control="rich-text" @label="Body" as |field|>
            <field.Control @toolbarLabel="Styles" @toolLabels={{toolLabels}} />
          </f.Field>
          <f.Submit @text="Save" />
          <f.Reset @text="Start over" />
        </Form>
      </template>,
    )
    await testElement('fw-submit').should.readAs('Save')
    await testElement('fw-reset').should.readAs('Start over')
    await ui.resume.read('prompt').should.equal('Pick one')
    await ui.attachments.read('dropText').should.equal('⟦Ćĥōōśē ƒĩĺēś⟧ or drag it in')
    await testElement('fw-remove', '«cv.pdf»')
      .attribute('aria-label')
      .should.equal('Delete «cv.pdf»')
    await ui.body.read('toolbarLabel').should.equal('Styles')
    await testElement('fw-tool', 'bold').attribute('aria-label').should.equal('Strong')
    await testElement('fw-tool', 'heading-2').attribute('title').should.equal('Title')
    // Tools without a label still translate.
    await testElement('fw-tool', 'italic').attribute('aria-label').should.equal('⟦Ĩţàĺĩć⟧')

    await ui.name.fillIn('Grace')
    await testElement('fw-commit').attribute('aria-label').should.equal('Keep')
    await testElement('fw-cancel').attribute('aria-label').should.equal('Undo')

    await ui.attachments.dragEnter()
    await ui.attachments.read('dropText').should.equal('Let go')
    await ui.attachments.dragLeave()
    await ui.attachments.drop(exe('setup.exe'))
    assert.strictEqual(ui.attachments.rejected, 'Nope: setup.exe')
    await ui.attachments.select(pdf('a.pdf'))
    await ui.attachments.read('progressLabel').should.equal('Sending a.pdf')
    fail(new Error('Boom'))
    await ui.attachments.waitForUploads()
    await testElement('fw-retry').should.readAs('Again')
  })

  test('without a translator, the strings are English', async function (assert) {
    const model = new Model()
    model.resume = { name: 'cv.pdf' }
    const ui = new TestForm()
    let fail: (reason?: unknown) => void = () => {}
    const upload = () =>
      new Promise((_resolve, reject) => {
        fail = reject
      })

    await render(
      <template>
        <Form @model={{model}} @requireConfirm={{true}} as |f|>
          <f.Field @for="name" @label="Name" />
          <f.Field @for="resume" @control="file" @label="Résumé" @optionLabel="name" />
          <f.Field @for="attachments" @control="files" @label="Files" as |field|>
            <field.Control @accept=".pdf" @upload={{upload}} />
          </f.Field>
          <f.Field @for="body" @control="rich-text" @label="Body" />
          <f.Field @for="departure" @control="date-picker" @label="Departure" @placeholder="Pick" />
          <f.Submit />
          <f.Reset />
        </Form>
      </template>,
    )
    await testElement('fw-submit').should.readAs('Submit')
    await testElement('fw-reset').should.readAs('Reset')
    await ui.resume.read('prompt').should.equal('Choose a file')
    await ui.attachments.read('dropText').should.equal('Choose files or drop here')
    await testElement('fw-remove', 'cv.pdf').attribute('aria-label').should.equal('Remove cv.pdf')
    await ui.body.read('toolbarLabel').should.equal('Formatting')
    await ui.body
      .read('toolLabels')
      .should.eql([
        'Bold',
        'Italic',
        'Strikethrough',
        'Heading 2',
        'Heading 3',
        'Bulleted list',
        'Numbered list',
        'Quote',
        'Undo',
        'Redo',
      ])
    await ui.departure.controlAttribute('aria-label').should.equal('Departure: Pick')

    await ui.name.fillIn('Grace')
    await testElement('fw-commit').attribute('aria-label').should.equal('Apply')
    await testElement('fw-cancel').attribute('aria-label').should.equal('Cancel')

    await ui.attachments.dragEnter()
    await ui.attachments.read('dropText').should.equal('Drop to add')
    await ui.attachments.dragLeave()
    await ui.attachments.drop(exe('setup.exe'))
    assert.strictEqual(ui.attachments.rejected, 'Not an accepted type: setup.exe')
    await ui.attachments.select(pdf('a.pdf'))
    await ui.attachments.read('progressLabel').should.equal('Uploading a.pdf')
    fail(undefined)
    await ui.attachments.waitForUploads()
    await testElement('fw-retry').should.readAs('Retry')
    await testElement('fw-upload-error').should.readAs('Upload failed')
    await ui.attachments.retry('a.pdf')
  })
})
