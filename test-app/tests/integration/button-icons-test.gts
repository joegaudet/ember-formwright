import { module, test } from 'qunit'
import { setupRenderingTest } from 'test-app/tests/helpers'
import { click, render, getRootElement } from '@ember/test-helpers'
import { tracked } from '@glimmer/tracking'
import type { TOC } from '@ember/component/template-only'
import { Form } from '@ember-formwright/ember'
import { registerButtonIcons } from '@ember-formwright/test-support'
import { registerFileUploadControls } from '@ember-formwright/file-upload'

registerFileUploadControls()

/** An app's icon: a component that renders an SVG and takes the attributes Formwright gives. */
const icon = (name: string): TOC<{ Element: SVGSVGElement }> => <template>
  <svg data-test-icon={{name}} viewBox="0 0 24 24" ...attributes />
</template>

const Save = icon('save')
const Undo = icon('undo')
const Plus = icon('plus')
const Trash = icon('trash')
const Send = icon('send')

class Line {
  @tracked sku = 'OAK'
}

class Order {
  @tracked customer = 'Ada'
  @tracked lines: Line[] = [new Line()]
}

const newLine = () => new Line()

/** The name of the icon in each button, in order: "-" for a button without one. */
function iconsOf(root: Element | Document): string[] {
  return [...root.querySelectorAll('button')].map(button => {
    const svg = button.querySelector('svg')
    return svg?.getAttribute('data-test-icon') ?? (svg ? 'built-in' : '-')
  })
}

module('Integration | button icons', function (hooks) {
  setupRenderingTest(hooks)

  test('without registered icons, the buttons have no icon', async function (assert) {
    const model = new Order()
    await render(
      <template>
        <Form @model={{model}} as |f|>
          <f.Submit />
          <f.Reset />
        </Form>
      </template>,
    )
    assert.deepEqual(iconsOf(getRootElement()), ['-', '-'])
  })

  test('registered icons show in the submit, reset and list buttons, beside their words', async function (assert) {
    registerButtonIcons({
      submit: Save,
      reset: Undo,
      'list-add': Plus,
      'list-remove': Trash,
    })
    const model = new Order()
    await render(
      <template>
        <Form @model={{model}} as |f|>
          <f.List @for="lines" @add={{newLine}} as |l|>
            <l.Item as |item|>
              <item.Remove />
            </l.Item>
            <l.Add>Add line item</l.Add>
          </f.List>
          <f.Submit />
          <f.Reset />
        </Form>
      </template>,
    )
    assert.deepEqual(iconsOf(getRootElement()), ['trash', 'plus', 'save', 'undo'])
    const submit = getRootElement().querySelector('[data-test-fw-submit]')!
    assert.dom(submit.querySelector('svg')).hasAttribute('aria-hidden', 'true')
    assert.dom(submit.querySelector('svg')).hasClass('fw-icon')
    assert.dom(submit).hasText('Submit', 'the words, and so the name, do not change')
  })

  test('@icon on one button wins over the registered icon', async function (assert) {
    registerButtonIcons({ submit: Save })
    const model = new Order()
    await render(
      <template>
        <Form @model={{model}} as |f|>
          <f.Submit @icon={{Send}} />
          <f.Button @icon={{Plus}}>More</f.Button>
        </Form>
      </template>,
    )
    assert.deepEqual(iconsOf(getRootElement()), ['send', 'plus'])
  })

  test('a registered commit or cancel icon takes the place of the built-in one', async function (assert) {
    registerButtonIcons({ commit: Save })
    const model = new Order()
    await render(
      <template>
        <Form @model={{model}} @inline={{true}} as |f|>
          <f.Field @for="customer" />
        </Form>
      </template>,
    )
    await click('[data-test-fw-display]')
    const commit = getRootElement().querySelector('[data-test-fw-commit]')!
    const cancel = getRootElement().querySelector('[data-test-fw-cancel]')!
    assert.dom(commit.querySelector('[data-test-icon="save"]')).exists()
    assert.dom(cancel.querySelector('svg.fw-icon')).exists('the built-in cross stays')
  })
})
