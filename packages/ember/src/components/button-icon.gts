import Component from '@glimmer/component'
import { buttonIcon, type ButtonIconComponent, type ButtonRole } from '../icons.ts'

export interface ButtonIconSignature {
  Args: {
    /** The role of the button: the icon is the one that the app registered for it. */
    role?: ButtonRole
    /** An icon for this button only. It wins over the registered icon. */
    icon?: ButtonIconComponent
  }
}

const eq = (a: unknown, b: unknown) => a === b

/**
 * The icon of a button: `@icon`, else the app's icon for `@role` (`registerButtonIcons`), else
 * the built-in icon of the role (a check for commit, a cross for cancel), else nothing. Each
 * built-in button draws its icon with this part, so all of them follow the same rule.
 */
export default class ButtonIcon extends Component<ButtonIconSignature> {
  get icon(): ButtonIconComponent | undefined {
    return this.args.icon ?? buttonIcon(this, this.args.role)
  }

  <template>
    {{#if this.icon}}
      <this.icon class="fw-icon" aria-hidden="true" />
    {{else if (eq @role "commit")}}
      <svg class="fw-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path
          d="M20 6 9 17l-5-5"
        /></svg>
    {{else if (eq @role "cancel")}}
      <svg class="fw-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path
          d="M18 6 6 18M6 6l12 12"
        /></svg>
    {{/if}}
  </template>
}
