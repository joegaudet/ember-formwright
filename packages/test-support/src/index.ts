import { isFunction, isObject } from '@sindresorhus/is'
import {
  blur,
  click,
  fillIn,
  find,
  getRootElement,
  select as selectOption,
  settled,
} from '@ember/test-helpers'
import { ComponentHarness, Harness, testId, type EnvConfig, type Query } from '@harnessed-ts/core'
import { ElementQuery } from './element-query.js'

/**
 * Harnesses drive a Formwright form the way a user would, through the normalized
 * `data-test-fw-*` selectors every Formwright form renders:
 *
 *   data-test-fw-form="<name>"      the <form> (or a nested form's <fieldset>)
 *   data-test-fw-field="<path>"     a field, by its normalized model path
 *   data-test-fw-path="<a.b.path>"  the field's path from the root form
 *   data-test-fw-type="<control>"   the field's control name
 *   data-test-fw-label | -hint | -error | -display | -commit | -cancel
 *   data-test-fw-option="<key>"     one option of a select, radio or checkbox group
 *   data-test-fw-submit | -reset | -button
 *
 * Describe a form once as a class, and its fields and nested forms with decorators:
 *
 *   class SignupForm extends FormHarness {
 *     static formName = 'signup'
 *     @field(InputHarness) declare email: InputHarness
 *     @field(SelectHarness, 'plan.id') declare plan: SelectHarness
 *     @form(AddressForm) declare address: AddressForm
 *   }
 *
 * Child harnesses are created on first use and kept, so `signup.email` is one object for the
 * life of `signup`. Only the DOM lookup behind it is live, so it survives re-renders.
 *
 * Form and field harnesses extend Harnessed's `ComponentHarness`. With
 * `@harnessed-ts/should/register` in the test setup, every method has a `should`, and
 * `read(name)` gives one to a getter:
 *
 *   await signup.email.read('value').should.equal('ada@example.com')
 *   await signup.email.should.not.be.absent()
 */

export const selectors = {
  form: (name?: string) => (name ? `[data-test-fw-form="${name}"]` : '[data-test-fw-form]'),
  field: (path: string) => `[data-test-fw-field="${normalizePath(path)}"]`,
  option: (key: string) => `[data-test-fw-option="${CSS.escape(key)}"]`,
}

export function normalizePath(path: string): string {
  return path
    .trim()
    .replace(/\[(\w+)\]/g, '.$1')
    .replace(/^\./, '')
}

class NotFound extends Error {}

/** The selector of a `data-test-<name>` hook, with a value or any value. */
const hook = (name: string, value?: string) =>
  value === undefined ? `[data-test-${name}]` : `[data-test-${name}="${CSS.escape(value)}"]`

/**
 * One element of the page or of a form, for the markup that has no harness of its own: a
 * button, a status text, a popover. Its methods have a `should`:
 * `await part.attribute('aria-label').should.equal('Apply')`, and `part.should.readAs()` and
 * `part.should.be.absent()` assert on the element.
 */
export class PartHarness extends ComponentHarness {
  private readonly scope: () => Element
  private readonly selector: string
  private readonly find?: () => Element

  /**
   * @param scope the element to look in
   * @param selector the CSS selector of the element, also its description in errors
   * @param find finds the element itself, when one selector cannot
   */
  constructor(scope: () => Element, selector: string, find?: () => Element) {
    super(ENV)
    this.scope = scope
    this.selector = selector
    this.find = find
  }

  /** The element, looked up on every read. */
  get element(): HTMLElement {
    if (this.find) return this.find() as HTMLElement
    return required(this.scope().querySelector<HTMLElement>(this.selector), this.selector)
  }

  override get self(): Query {
    return new ElementQuery(
      lookup(() => this.element),
      this.selector,
    )
  }

  /** The text, with the white space collapsed. */
  async text(): Promise<string> {
    return this.element.textContent?.replace(/\s+/g, ' ').trim() ?? ''
  }

  async attribute(name: string): Promise<string | null> {
    return this.element.getAttribute(name)
  }

  async hasClass(name: string): Promise<boolean> {
    return this.element.classList.contains(name)
  }

  /** The tag name in lower case, for example `button`. */
  async tagName(): Promise<string> {
    return this.element.tagName.toLowerCase()
  }

  async isFocused(): Promise<boolean> {
    return document.activeElement === this.element
  }

  async isDisabled(): Promise<boolean> {
    return (this.element as HTMLButtonElement).disabled === true
  }

  async click(): Promise<void> {
    await click(this.element)
  }
}

export function testElement(name: string, value?: string): PartHarness {
  return new PartHarness(() => getRootElement() as Element, hook(name, value))
}

function required<T>(value: T | null | undefined, description: string): T {
  if (value === null || value === undefined) {
    throw new NotFound(`Formwright harness: no ${description} found`)
  }
  return value
}

/** The element `get` returns, or undefined when it is not on the page. */
function lookup(get: () => Element): () => Element | undefined {
  return () => {
    try {
      return get()
    } catch (error) {
      if (error instanceof NotFound) return undefined
      throw error
    }
  }
}

// shortcut: Formwright harnesses find their elements themselves, so the env and host are
// placeholders, and Harnessed element decorators (`@ByRole`) do not work inside them.
const ENV: EnvConfig = { driver: 'formwright' }
const host = Harness({ host: testId('formwright') })
const decorateHost = (Class: abstract new (...args: never[]) => unknown) =>
  host(Class, {} as ClassDecoratorContext)

/** What `read(key, ...args)` resolves to: a method's result, or a getter's value. */
export type ReadValue<V> = V extends (...args: never[]) => infer R ? Awaited<R> : V

/** Reads a getter, or calls a method, as a promise, so `should` can assert on it. */
async function read<T, K extends keyof T>(
  harness: T,
  key: K,
  args: unknown[],
): Promise<ReadValue<T[K]>> {
  const value = harness[key]
  return (isFunction(value) ? await value.apply(harness, args) : value) as ReadValue<T[K]>
}

/** Elements that belong to `scope` itself, not to a form nested inside it. */
function own(scope: Element, selector: string): Element[] {
  return [...scope.querySelectorAll(selector)].filter(
    el => el.closest('[data-test-fw-form]') === scope,
  )
}

type Scope = () => Element

// ---- fields ----------------------------------------------------------------------------

/**
 * A field of any control. Subclass it for your own controls: add getters that read the
 * control and async methods that act on it, and list the control names it drives.
 */
export class FieldHarness extends ComponentHarness {
  /** Control names (data-test-fw-type) this harness can drive; empty means any. */
  static controls: readonly string[] = []

  readonly path: string
  private readonly scope: Scope

  constructor(scope: Scope, path: string) {
    super(ENV)
    this.scope = scope
    this.path = normalizePath(path)
  }

  /** The field's wrapper element, as a Harnessed query: `field.should.be.absent()`. */
  override get self(): Query {
    return new ElementQuery(
      lookup(() => this.element),
      `field "${this.path}"`,
    )
  }

  /** A field harness addresses one field, so only `nth(0)` exists. */
  override nth(index: number): this {
    if (index === 0) return this
    throw new Error(
      `Formwright harness: "${this.path}" addresses one field; it has no nth(${index})`,
    )
  }

  /**
   * Any getter of this harness, or any method called with `args`, as a promise, for
   * `should`: `await field.read('errors').should.eql(['Required'])`.
   */
  async read<K extends keyof this>(key: K, ...args: unknown[]): Promise<ReadValue<this[K]>> {
    return read(this, key, args)
  }

  /** The field's wrapper element, looked up on every read. */
  get element(): Element {
    const [el] = own(this.scope(), selectors.field(this.path))
    const element = required(el, `field "${this.path}"`)
    const { controls } = this.constructor as typeof FieldHarness
    const type = element.getAttribute('data-test-fw-type') ?? 'input'
    if (controls.length && !controls.includes(type)) {
      throw new Error(
        `Formwright harness: field "${this.path}" is a "${type}" control; this harness drives ${controls.join(', ')}`,
      )
    }
    return element
  }

  /** The element the field's <label> points at, or its first input. */
  get control(): HTMLElement {
    const element = this.element
    const id = element.querySelector('label[data-test-fw-label]')?.getAttribute('for')
    return required(
      (id && element.querySelector<HTMLElement>(`#${CSS.escape(id)}`)) ||
        element.querySelector<HTMLElement>('input, select, textarea'),
      `control in field "${this.path}"`,
    )
  }

  get type(): string {
    return this.element.getAttribute('data-test-fw-type') ?? 'input'
  }

  get label(): string | undefined {
    return this.element.querySelector('[data-test-fw-label]')?.textContent?.replace('*', '').trim()
  }

  get hint(): string | undefined {
    return this.element.querySelector('[data-test-fw-hint]')?.textContent?.trim()
  }

  get errors(): string[] {
    return [...this.element.querySelectorAll('[data-test-fw-error]')].map(e =>
      e.textContent!.trim(),
    )
  }

  get isInvalid(): boolean {
    return this.element.hasAttribute('data-invalid')
  }

  get isDirty(): boolean {
    return this.element.hasAttribute('data-dirty')
  }

  get isRequired(): boolean {
    return this.element.hasAttribute('data-required')
  }

  get isDisabled(): boolean {
    const control = this.element.querySelector<HTMLInputElement>('input, select, textarea, button')
    return Boolean(control?.disabled) || this.element.hasAttribute('data-disabled')
  }

  /** The inline value shown before editing (`@inline` forms). */
  get displayText(): string | undefined {
    return this.element.querySelector('[data-test-fw-display]')?.textContent?.trim()
  }

  /** Whether the field's control has the focus. */
  get isFocused(): boolean {
    return document.activeElement === this.control
  }

  /** Whether the label is the `<legend>` of a group (radio, checkbox group, custom groups). */
  get hasLegend(): boolean {
    return this.element.querySelector('legend[data-test-fw-label]') !== null
  }

  /**
   * The texts that describe the field to assistive technology: what its `aria-describedby`
   * points at (the hint and the errors). Empty texts are left out.
   */
  get descriptions(): string[] {
    const ids = this.element.querySelector('[aria-describedby]')?.getAttribute('aria-describedby')
    return (ids ?? '')
      .split(/\s+/)
      .map(id => (id ? document.getElementById(id)?.textContent?.trim() : undefined))
      .filter((text): text is string => Boolean(text))
  }

  /** The character count that `@showCount` shows, e.g. "7 / 200". */
  get characterCount(): string | undefined {
    return this.element.querySelector('[data-test-fw-count]')?.textContent?.trim()
  }

  /** One attribute of the control, e.g. `type`, `maxlength` or `aria-invalid`. */
  async controlAttribute(name: string): Promise<string | null> {
    return this.control.getAttribute(name)
  }

  /**
   * A part of the field by its `data-test-fw-<name>` hook, as a harness:
   * `await field.part('commit').should.not.be.absent()`.
   */
  part(name: string, value?: string): PartHarness {
    return new PartHarness(() => this.element, hook(`fw-${name}`, value))
  }

  /** One attribute of the field's wrapper, e.g. `data-dirty` or `data-test-fw-path`. */
  async attribute(name: string): Promise<string | null> {
    return this.element.getAttribute(name)
  }

  /** Whether the field shows a control now. An inline field shows none until `edit()`. */
  get hasControl(): boolean {
    return this.element.querySelector('input, select, textarea') !== null
  }

  /** The native popover of a callout (`@callout`), as a harness. */
  get popover(): PartHarness {
    return new PartHarness(() => this.element, '[popover]')
  }

  /** Clicks the control, for a custom control that is a button. */
  async clickControl(): Promise<void> {
    await click(this.control)
  }

  /** Whether one option of a select, radio or checkbox group is disabled. */
  async isOptionDisabled(key: string): Promise<boolean> {
    const option = this.option(key) as HTMLInputElement
    return option.disabled || option.hasAttribute('disabled')
  }

  /** Inline editing: open the control. */
  async edit(): Promise<void> {
    await click(
      required(this.element.querySelector('[data-test-fw-display]'), `display for "${this.path}"`),
    )
  }

  /** Confirm mode / inline editing: apply the pending value. */
  async commit(): Promise<void> {
    await click(
      required(this.element.querySelector('[data-test-fw-commit]'), `commit for "${this.path}"`),
    )
  }

  /** Confirm mode / inline editing: discard the pending value. */
  async cancel(): Promise<void> {
    await click(
      required(this.element.querySelector('[data-test-fw-cancel]'), `cancel for "${this.path}"`),
    )
  }

  protected option(key: string): Element {
    return required(
      this.element.querySelector(selectors.option(key)),
      `option "${key}" in "${this.path}"`,
    )
  }
}

/** Text-like inputs: input, email, password, search, tel, url, color, date, time, textarea. */
export class InputHarness extends FieldHarness {
  static override controls = [
    'input',
    'text',
    'email',
    'password',
    'search',
    'tel',
    'url',
    'color',
    'date',
    'datetime',
    'time',
    'textarea',
    'masked',
  ]

  get value(): string {
    return (this.control as HTMLInputElement).value
  }

  async fillIn(text: string): Promise<void> {
    await fillIn(this.control, text)
  }
}

/** number and range: reads as a number, or null when empty. */
export class NumberHarness extends FieldHarness {
  static override controls = ['number', 'range']

  get value(): number | null {
    const raw = (this.control as HTMLInputElement).value
    return raw === '' ? null : Number(raw)
  }

  async fillIn(text: string | number): Promise<void> {
    await fillIn(this.control, String(text))
  }
}

/** currency: types the way a user would, then leaves the field so it shows formatted. */
export class CurrencyHarness extends FieldHarness {
  static override controls = ['currency']

  /** The text shown, e.g. "€1,200.00" (no-break spaces normalized to spaces). */
  get value(): string {
    return (this.control as HTMLInputElement).value.replace(/\s/g, ' ')
  }

  async fillIn(text: string): Promise<void> {
    await fillIn(this.control, text)
    await blur(this.control)
  }
}

export class SelectHarness extends FieldHarness {
  static override controls = ['select']

  /** The selected option's key, or null for the placeholder. */
  get value(): string | null {
    return (this.control as HTMLSelectElement).value || null
  }

  get options(): string[] {
    return [...this.element.querySelectorAll('[data-test-fw-option]')].map(o =>
      o.getAttribute('data-test-fw-option')!,
    )
  }

  /** The text of the selected option, or of the placeholder. */
  get selectedText(): string | undefined {
    return (this.control as HTMLSelectElement).selectedOptions[0]?.textContent?.trim()
  }

  async select(key: string): Promise<void> {
    await selectOption(this.control, key)
  }
}

export class RadioHarness extends FieldHarness {
  static override controls = ['radio']

  get value(): string | null {
    return (
      this.element.querySelector<HTMLInputElement>('[data-test-fw-option]:checked')?.value ?? null
    )
  }

  get options(): string[] {
    return [...this.element.querySelectorAll('[data-test-fw-option]')].map(o =>
      o.getAttribute('data-test-fw-option')!,
    )
  }

  async select(key: string): Promise<void> {
    await click(this.option(key))
  }
}

export class CheckboxHarness extends FieldHarness {
  static override controls = ['checkbox']

  get value(): boolean {
    return (this.control as HTMLInputElement).checked
  }

  async check(): Promise<void> {
    if (!this.value) await click(this.control)
  }

  async uncheck(): Promise<void> {
    if (this.value) await click(this.control)
  }

  async toggle(): Promise<void> {
    await click(this.control)
  }
}

export class CheckboxGroupHarness extends FieldHarness {
  static override controls = ['checkbox-group']

  /** The keys of the checked options. */
  get value(): string[] {
    return [
      ...this.element.querySelectorAll<HTMLInputElement>('[data-test-fw-option]:checked'),
    ].map(box => box.value)
  }

  /** Makes exactly these keys checked. */
  async select(keys: string[]): Promise<void> {
    const wanted = new Set(keys)
    for (const box of this.element.querySelectorAll<HTMLInputElement>('[data-test-fw-option]')) {
      if (box.checked !== wanted.has(box.value)) await click(box)
    }
  }

  async toggle(key: string): Promise<void> {
    await click(this.option(key))
  }
}

// ---- forms -----------------------------------------------------------------------------

export type HarnessClass<T> = new (...args: any[]) => T

/**
 * A form. Use it directly (`new FormHarness('signup')`) or subclass it and declare the form's
 * fields with `@field` and nested forms with `@form`.
 */
export class FormHarness extends ComponentHarness {
  /** The `@name` of the form this class describes; the constructor argument wins. */
  static formName?: string

  /** The form's `@name`. Not `name`, so a form can have a field called `name`. */
  readonly formName: string | undefined
  private readonly scope: Scope
  /** Child harnesses by path or name, then by class. */
  private readonly children = new Map<string, Map<HarnessClass<unknown>, unknown>>()

  /**
   * @param name the form's `@name`; default `static formName`, else the first form on the page
   * @param parent the form this one is nested in
   */
  constructor(name?: string, parent?: FormHarness) {
    super(ENV)
    this.formName = name ?? (this.constructor as typeof FormHarness).formName
    const description = this.formName ? `form "${this.formName}"` : 'form'
    this.scope = parent
      ? () =>
          required(
            parent.element.querySelector(selectors.form(this.formName)),
            `nested ${description}`,
          )
      : () => required(find(selectors.form(this.formName)), description)
  }

  /** The <form> (or nested <fieldset>), looked up on every read. */
  get element(): Element {
    return this.scope()
  }

  /** The form element, as a Harnessed query: `form.should.not.be.absent()`. */
  override get self(): Query {
    return new ElementQuery(lookup(this.scope), this.formName ? `form "${this.formName}"` : 'form')
  }

  /** A form harness addresses one form, so only `nth(0)` exists. */
  override nth(index: number): this {
    if (index === 0) return this
    throw new Error(
      `Formwright harness: ${this.formName ? `"${this.formName}"` : 'this harness'} addresses one form; it has no nth(${index})`,
    )
  }

  /**
   * Any getter of this harness, or any method called with `args`, as a promise, for
   * `should`: `await form.read('status').should.equal('clean')`.
   */
  async read<K extends keyof this>(key: K, ...args: unknown[]): Promise<ReadValue<this[K]>> {
    return read(this, key, args)
  }

  /** The harness for one field, created once per path and class. */
  field<T extends FieldHarness>(path: string, Type: HarnessClass<T>): T {
    return this.child(`field:${normalizePath(path)}`, Type, () => new Type(this.scope, path))
  }

  /** The harness for a list (`<f.List @for>`), created once per path and item class. */
  list<T extends FormHarness = FormHarness>(path: string, Type?: HarnessClass<T>): ListHarness<T> {
    const Item = (Type ?? FormHarness) as HarnessClass<T>
    return this.child(
      `list:${normalizePath(path)}`,
      Item as HarnessClass<unknown>,
      () => new ListHarness<T>(this, path, Item),
    ) as ListHarness<T>
  }

  /** The harness for a nested form (`<f.Form @name>`), created once per name and class. */
  form<T extends FormHarness = FormHarness>(name: string, Type?: HarnessClass<T>): T {
    const Class = (Type ?? FormHarness) as HarnessClass<T>
    return this.child(`form:${name}`, Class, () => new Class(name, this))
  }

  private child<T>(key: string, Type: HarnessClass<T>, create: () => T): T {
    let byClass = this.children.get(key)
    if (!byClass) this.children.set(key, (byClass = new Map()))
    if (!byClass.has(Type)) byClass.set(Type, create())
    return byClass.get(Type) as T
  }

  /**
   * A part of the form by its `data-test-fw-<name>` hook, as a harness:
   * `await form.part('submit').should.readAs('Save')`.
   */
  part(name: string, value?: string): PartHarness {
    return new PartHarness(this.scope, hook(`fw-${name}`, value))
  }

  /** One attribute of the form element, e.g. `data-status` or `data-submitting`. */
  async attribute(name: string): Promise<string | null> {
    return this.element.getAttribute(name)
  }

  /** The text of the form's own `<legend>` (`@legend` on a nested form). */
  get legend(): string | undefined {
    return own(this.element, 'legend')[0]?.textContent?.trim()
  }

  /** The path of each field in the form, nested forms too, in the order of the page. */
  get fieldPaths(): string[] {
    return [...this.element.querySelectorAll('[data-test-fw-field]')].map(el =>
      el.getAttribute('data-test-fw-field')!,
    )
  }

  /** Form-level errors rendered by `<f.Errors />`. */
  get errors(): string[] {
    return own(this.element, '[data-test-fw-errors] [data-test-fw-error]')
      .filter(e => !e.closest('[data-test-fw-field]'))
      .map(e => e.textContent!.trim())
  }

  get isSubmitting(): boolean {
    return this.root.hasAttribute('data-submitting')
  }

  get isDirty(): boolean {
    return this.root.hasAttribute('data-dirty')
  }

  /** The form's state: `clean`, `dirty`, `invalid` or `submitting`. A nested form has its own. */
  get status(): 'clean' | 'dirty' | 'invalid' | 'submitting' {
    return this.element.getAttribute('data-status') as 'clean' | 'dirty' | 'invalid' | 'submitting'
  }

  private get root(): Element {
    return this.element.closest('form') ?? this.element
  }

  /** Clicks the form's submit button if it has one, otherwise submits the <form>. */
  async submit(): Promise<void> {
    const button = this.root.querySelector('[data-test-fw-submit]')
    if (button) {
      await click(button)
    } else {
      ;(this.root as HTMLFormElement).requestSubmit()
      await settled()
    }
  }

  async reset(): Promise<void> {
    await click(
      required(own(this.element, '[data-test-fw-reset]')[0], '<f.Reset /> button in this form'),
    )
  }
}

/**
 * A list (`<f.List @for="lines">`): its items are nested forms named `lines.0`, `lines.1`...
 * Declare it with `@list(LineForm)`, where `LineForm` describes the fields of one item.
 */
export class ListHarness<T extends FormHarness = FormHarness> extends ComponentHarness {
  readonly path: string
  private readonly parent: FormHarness
  /** Starts with `_`: the `should` proxy wraps each function property, and a class must stay constructible. */
  private readonly _itemClass: HarnessClass<T>

  constructor(parent: FormHarness, path: string, Item: HarnessClass<T>) {
    super(ENV)
    this.parent = parent
    this.path = normalizePath(path)
    this._itemClass = Item
  }

  /** The list's element, looked up on every read. */
  get element(): Element {
    return required(
      this.parent.element.querySelector(`[data-test-fw-list="${this.path}"]`),
      `list "${this.path}"`,
    )
  }

  override get self(): Query {
    return new ElementQuery(
      lookup(() => this.element),
      `list "${this.path}"`,
    )
  }

  /**
   * Any getter of this harness, or any method called with `args`, as a promise, for
   * `should`: `await list.read('length').should.equal(3)`.
   */
  async read<K extends keyof this>(key: K, ...args: unknown[]): Promise<ReadValue<this[K]>> {
    return read(this, key, args)
  }

  private get items(): Element[] {
    const itemName = new RegExp(`^${this.path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\.\\d+$`)
    return [...this.element.querySelectorAll('[data-test-fw-form]')].filter(el =>
      itemName.test(el.getAttribute('data-test-fw-form') ?? ''),
    )
  }

  /** The number of items. Not `count`: the Harnessed base class has a `count()` method. */
  get length(): number {
    return this.items.length
  }

  /** The harness of the item at `index`, from 0. */
  item(index: number): T {
    return new this._itemClass(`${this.path}.${index}`, this.parent)
  }

  private button(index: number, role: 'remove' | 'up' | 'down'): Element {
    const item = required(this.items[index], `item ${index} of list "${this.path}"`)
    return required(
      item.querySelector(`[data-test-fw-list-${role}]`),
      `the ${role} button of item ${index} in list "${this.path}"`,
    )
  }

  /** The add button of the list, as a harness. */
  get addButton(): PartHarness {
    return new PartHarness(() => this.element, '[data-test-fw-list-add]')
  }

  /** The remove, up or down button of the item at `index`, as a harness. */
  itemButton(index: number, role: 'remove' | 'up' | 'down'): PartHarness {
    return new PartHarness(
      () => this.element,
      `[data-test-fw-list-${role}]`,
      () => this.button(index, role),
    )
  }

  /** Clicks the add button of the list. */
  async add(): Promise<void> {
    await click(
      required(
        this.element.querySelector('[data-test-fw-list-add]'),
        `the add button of list "${this.path}"`,
      ),
    )
  }

  /** Clicks the remove button of the item at `index`. */
  async remove(index: number): Promise<void> {
    await click(this.button(index, 'remove'))
  }

  /** Moves the item at `from` to `to`, one place at a time, with its up or down button. */
  async move(from: number, to: number): Promise<void> {
    for (let at = from; at !== to; at += to < from ? -1 : 1) {
      await click(this.button(at, to < from ? 'up' : 'down'))
    }
  }
}

/**
 * The harness of a field of a schema form, whatever its control: the members of the harness of
 * that control (`fillIn` for an input, `select` for a select, `check` for a checkbox...).
 */
export interface AutoFieldHarness extends FieldHarness {
  readonly value: any
  fillIn(text: string | number): Promise<void>
  select(key: string | string[]): Promise<void>
  check(): Promise<void>
  uncheck(): Promise<void>
  toggle(key?: string): Promise<void>
}

/** The harness class for each control type (data-test-fw-type). */
const HARNESS_FOR: Record<string, HarnessClass<FieldHarness>> = {
  number: NumberHarness,
  range: NumberHarness,
  currency: CurrencyHarness,
  select: SelectHarness,
  'native-select': SelectHarness,
  radio: RadioHarness,
  checkbox: CheckboxHarness,
  switch: CheckboxHarness,
  'checkbox-group': CheckboxGroupHarness,
}

const harnessFor = (type: string): HarnessClass<FieldHarness> =>
  HARNESS_FOR[type] ?? (InputHarness.controls.includes(type) ? InputHarness : FieldHarness)

/**
 * Goes from `form` into the nested forms and list items that `parts` name: `address.city` goes
 * into the nested form `address`, `lines.0.sku` into item 0 of the list `lines`.
 */
function locateField(form: FormHarness, parts: string[]): [FormHarness, string] {
  const [part, next] = parts
  if (parts.length < 2 || part === undefined || next === undefined) return [form, parts.join('.')]
  if (/^\d+$/.test(next) && form.element.querySelector(`[data-test-fw-list="${part}"]`)) {
    return locateField(form.list(part).item(Number(next)), parts.slice(2))
  }
  if (form.element.querySelector(selectors.form(part))) {
    return locateField(form.form(part), parts.slice(1))
  }
  return [form, parts.join('.')]
}

/**
 * A form from `<SchemaForm>`, or a form with `<SchemaFields>`. It finds a field by its path from
 * the root: `address.city` goes into the nested form `address`, and `lines.0.sku` into item 0 of
 * the list `lines`. It picks the harness of the field's control.
 */
export class SchemaFormHarness extends FormHarness {
  /** The form that holds the field at `path`, and the path of the field in that form. */
  private locate(path: string): [FormHarness, string] {
    return locateField(this, normalizePath(path).split('.'))
  }

  /** The harness of the field at `path`. With no class, the class of its control type. */
  override field<T extends FieldHarness = AutoFieldHarness>(
    path: string,
    Type?: HarnessClass<T>,
  ): T {
    const [form, rest] = this.locate(path)
    if (form !== this) {
      const Class = Type ?? (harnessFor(form.field(rest, FieldHarness).type) as HarnessClass<T>)
      return form.field(rest, Class)
    }
    const Class = Type ?? (harnessFor(super.field(rest, FieldHarness).type) as HarnessClass<T>)
    return super.field(rest, Class)
  }

  /** The list at `path`: `lines`, or `order.lines` in a nested form. */
  override list<T extends FormHarness = FormHarness>(
    path: string,
    Type?: HarnessClass<T>,
  ): ListHarness<T> {
    const parts = normalizePath(path).split('.')
    const last = parts.pop()!
    const [form] = parts.length
      ? this.locate(`${parts.join('.')}.${last}.x`)
      : [this as FormHarness]
    return form === this ? super.list(last, Type) : form.list(last, Type)
  }

  /** The branch picker of the `oneOf` or `anyOf` at `path`. */
  private branchPicker(path: string): Element {
    return required(
      this.element.querySelector(`[data-test-fw-branch="${normalizePath(path)}"]`),
      `branch picker "${path}"`,
    )
  }

  /** The index of the branch that the picker at `path` shows, or null. */
  async selectedBranch(path: string): Promise<number | null> {
    const radio = this.branchPicker(path).querySelector<HTMLInputElement>('input:checked')
    return radio ? Number(radio.value) : null
  }

  /** Picks the branch at `index` with the picker at `path`. */
  async selectBranch(path: string, index: number): Promise<void> {
    await click(
      required(
        this.branchPicker(path).querySelector(`input[value="${index}"]`),
        `branch ${index} of "${path}"`,
      ),
    )
  }

  /** The errors that the field at `path` shows. */
  errorsAt(path: string): string[] {
    return this.field(path, FieldHarness).errors
  }
}

decorateHost(FieldHarness)
decorateHost(FormHarness)
decorateHost(ListHarness)
decorateHost(SchemaFormHarness)
decorateHost(PartHarness)

// ---- decorators ------------------------------------------------------------------------

/**
 * Works with both decorator implementations in use: standard decorators
 * (`@field(InputHarness) accessor email!: InputHarness`) and the legacy ones Ember apps
 * compile with (`@field(InputHarness) declare email: InputHarness`).
 */
export interface HarnessDecorator<T> {
  <This extends FormHarness>(
    target: ClassAccessorDecoratorTarget<This, T>,
    context: ClassAccessorDecoratorContext<This, T>,
  ): ClassAccessorDecoratorResult<This, T>
  // Legacy: Babel defines the descriptor this returns; TypeScript types it as void.
  (prototype: FormHarness, key: string): void
}

function decorator<T>(get: (form: FormHarness, key: string) => T): HarnessDecorator<T> {
  return ((_target: unknown, contextOrKey: string | ClassAccessorDecoratorContext) => {
    const standard = isObject(contextOrKey)
    const key = String(standard ? contextOrKey.name : contextOrKey)
    function getter(this: FormHarness) {
      return get(this, key)
    }
    return standard ? { get: getter } : { configurable: true, enumerable: true, get: getter }
  }) as HarnessDecorator<T>
}

/**
 * Declares a field. The path defaults to the property name:
 *
 *   @field(InputHarness) declare email: InputHarness
 *   @field(InputHarness, 'address.city') declare city: InputHarness
 */
export function field<T extends FieldHarness>(
  Type: HarnessClass<T>,
  path?: string,
): HarnessDecorator<T> {
  return decorator((form, key) => form.field(path ?? key, Type))
}

/**
 * Declares a list (`<f.List @for="...">`). The path defaults to the property name, and the
 * class describes one item:
 *
 *   @list(LineForm) declare lines: ListHarness<LineForm>
 */
export function list<T extends FormHarness>(
  Type: HarnessClass<T>,
  path?: string,
): HarnessDecorator<ListHarness<T>> {
  return decorator((form, key) => form.list(path ?? key, Type))
}

/**
 * Declares a nested form (`<f.Form @name="...">`). The name defaults to the property name:
 *
 *   @form(AddressForm) declare address: AddressForm
 */
export function form<T extends FormHarness>(
  Type: HarnessClass<T>,
  name?: string,
): HarnessDecorator<T> {
  return decorator((parent, key) => parent.form(name ?? key, Type))
}

export { registerTranslator, pseudoTranslator, type Message, type Translator } from './i18n.js'
export { registerButtonIcons, type ButtonIcons } from './icons.js'
