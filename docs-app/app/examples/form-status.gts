import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { Label, Switch } from '@ember-joinery/ember'
import { Form } from '@ember-formwright/ember'

export class Profile {
  @tracked name = 'Ada'
}

export const createModel = () => new Profile()

const validator = (profile: Profile) => (profile.name ? {} : { name: ['Name is required'] })

export default class ProfileForm extends Component<{ Args: { model: Profile } }> {
  @tracked failNext = false
  @tracked note = ''

  toggleFail = (checked: boolean) => (this.failNext = checked)

  // Your data layer goes here; this pretends to call an API.
  save = async () => {
    this.note = ''
    await new Promise(resolve => setTimeout(resolve, 600))
    if (this.failNext) throw new Error('The server said no')
  }

  failed = () => (this.note = 'The save failed. Your change is still here: retry or reset.')

  <template>
    <Form
      @model={{@model}}
      @name="profile"
      @validator={{validator}}
      @onSubmit={{this.save}}
      @failedSubmit={{this.failed}}
      as |f|
    >
      <f.Field @for="name" @label="Name" />

      <Label class="switch">
        <Switch
          @checked={{this.failNext}}
          @onCheckedChange={{this.toggleFail}}
          data-test-fail-next
        />
        Make the next save fail
      </Label>

      <div class="actions">
        <f.Submit>Save</f.Submit>
        <f.Reset />
      </div>

      <p class="status">
        <code>f.state.status</code>
        is
        <output
          class="status-badge"
          data-status={{f.state.status.value}}
        >{{f.state.status.value}}</output>
      </p>
      <p class="status" data-test-summary>
        {{#if f.state.status.isSubmitting}}
          Saving…
        {{else if f.state.status.isInvalid}}
          Fix the errors above.
        {{else if f.state.status.isDirty}}
          You have unsaved changes.
        {{else}}
          Everything is saved.
        {{/if}}
      </p>
      <p class="status status-note" aria-live="polite">{{this.note}}</p>
    </Form>
  </template>
}
