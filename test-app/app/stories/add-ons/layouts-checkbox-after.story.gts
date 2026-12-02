import { Form } from '@ember-formwright/ember'
import { CheckboxAfter } from '@ember-formwright/layouts'
import '@ember-formwright/layouts/layouts.css'
import { createStoryProps } from '@jig-ts/ember'

const model = { terms: false, newsletter: true }

export const story = {
  name: 'Formwright/Add-ons/Layouts/Checkbox After',
  props: createStoryProps({
    label: { type: 'string', label: 'Label', defaultValue: 'I accept the terms' },
    hint: { type: 'string', label: 'Hint', defaultValue: 'You can read them at any time' },
    required: { type: 'boolean', label: 'Required', defaultValue: true },
  }),
}

export const template = <template>
  <Form @model={{model}} @name="story" @layout={{CheckboxAfter}} as |f|>
    <f.Field
      @for="terms"
      @control="checkbox"
      @label={{story.props.label}}
      @hint={{story.props.hint}}
      @required={{story.props.required}}
    />
    <f.Field @for="newsletter" @control="checkbox" @label="Send me the newsletter" />
  </Form>
</template>
