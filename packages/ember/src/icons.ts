import { getOwner } from '@ember/owner'
import type Owner from '@ember/owner'
import type { ComponentLike } from '@glint/template'

/**
 * What a built-in button does. Each button of Formwright has one role, and the app gives one
 * icon for each role: the same icon in each form.
 */
export type ButtonRole =
  | 'submit'
  | 'reset'
  | 'commit'
  | 'cancel'
  | 'list-add'
  | 'list-remove'
  | 'list-up'
  | 'list-down'
  | 'file-remove'
  | 'file-retry'

/**
 * An icon: a component that renders an SVG element. Formwright gives it the class `fw-icon`
 * and `aria-hidden="true"` (`...attributes`), because the words of the button are its name.
 */
export type ButtonIconComponent = ComponentLike<{ Element: SVGElement }>

/** The app's icons, by role. A role with no icon has none, or its built-in icon. */
export type ButtonIcons = Partial<Record<ButtonRole, ButtonIconComponent>>

/** Where the app registers its icons, as `translator:main` for the strings. */
export const BUTTON_ICONS = 'formwright-icons:main'

/** Registers the icons of the buttons for every form of the app (an instance initializer). */
export function registerButtonIcons(owner: Owner, icons: ButtonIcons): void {
  owner.register(BUTTON_ICONS, icons, { instantiate: false })
}

/** The app's icon for a role, if it registered one. `context` is anything with an owner. */
export function buttonIcon(
  context: object,
  role: ButtonRole | undefined,
): ButtonIconComponent | undefined {
  if (!role) return undefined
  const icons = getOwner(context)?.lookup(BUTTON_ICONS) as ButtonIcons | undefined
  return icons?.[role]
}
