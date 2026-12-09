import { tracked } from '@glimmer/tracking'
import type { TOC } from '@ember/component/template-only'
import { Form } from '@ember-formwright/ember'

export class Profile {
  @tracked name = 'Ada'
}

export const createModel = () => new Profile()

// Your icons: any component that renders an SVG. Formwright gives it `class="fw-icon"` and
// `aria-hidden="true"`, so the words of the button stay its name.
const Save: TOC<{ Element: SVGSVGElement }> = <template>
  <svg viewBox="0 0 24 24" ...attributes><path
      d="M15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9zM17 21v-7H7v7M7 3v4h7"
    /></svg>
</template>

const Undo: TOC<{ Element: SVGSVGElement }> = <template>
  <svg viewBox="0 0 24 24" ...attributes><path
      d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"
    /></svg>
</template>

const ProfileForm: TOC<{ Args: { model: Profile } }> = <template>
  <Form @model={{@model}} @name="profile" as |f|>
    <f.Field @for="name" @label="Name" />
    <f.Submit @icon={{Save}} @text="Save" />
    <f.Reset @icon={{Undo}} />
  </Form>
</template>

export default ProfileForm
