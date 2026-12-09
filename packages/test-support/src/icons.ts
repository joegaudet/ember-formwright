import { getContext, type TestContext } from '@ember/test-helpers'

/** The app's icons of the buttons, by role (`ButtonIcons` of `@ember-formwright/ember`). */
// Declared structurally, as the translator: test-support does not depend on the ember package.
export type ButtonIcons = Partial<Record<string, object>>

/**
 * Registers `icons` as the app's `formwright-icons:main` for the current test, the way an app
 * does with `registerButtonIcons` in an instance initializer. Call it once, before `render`.
 */
export function registerButtonIcons(icons: ButtonIcons): void {
  const { owner } = getContext() as TestContext
  owner.register('formwright-icons:main', icons, { instantiate: false })
}
