import Component from '@glimmer/component'
import { tracked } from '@glimmer/tracking'
import { hash } from '@ember/helper'
import { get } from '@ember/object'
import { modifier } from 'ember-modifier'
import type Owner from '@ember/owner'
import type { ComponentLike } from '@glint/template'
import { devWarn, fieldsOf, pickControl, type FieldDescriptor, type FieldHints } from './fields.ts'
import { fillContainers } from './model.ts'

/** A component of the yielded form whose args the schema decides at runtime. */
type Loose = ComponentLike<{ Args: Record<string, unknown>; Blocks: { default: [any] } }>

/** What `<Form as |f|>` yields, as SchemaFields uses it. */
export interface FormParts {
  Field: unknown
  Form: unknown
  List: unknown
  state: { model: object }
}

const NO_HINTS: FieldHints = {}
const cache = new WeakMap<object, WeakMap<FieldHints, readonly FieldDescriptor[]>>()

/** `fieldsOf`, once for each schema and hints object. */
function cachedFields(schema: object, hints: FieldHints = NO_HINTS): readonly FieldDescriptor[] {
  let byHints = cache.get(schema)
  if (!byHints) cache.set(schema, (byHints = new WeakMap()))
  let fields = byHints.get(hints)
  if (!fields) byHints.set(hints, (fields = fieldsOf(schema, { hints })))
  return fields
}

const CHOICES = new Set([
  'radio',
  'select',
  'native-select',
  'combobox',
  'checkbox-group',
  'toggle-group',
])

/** The overrides of one schema form: block fields by path, and the place where each one renders. */
export class Overrides {
  @tracked private claimed = new Set<string>()
  @tracked private targets = new Map<string, Element>()
  // Untracked copies: a read of a tracked value before its write in one render is an error.
  private readonly paths = new Set<string>()
  private readonly slots = new Map<string, Element>()

  readonly root: FormParts
  private readonly fields: () => readonly FieldDescriptor[]

  constructor(root: FormParts, fields: () => readonly FieldDescriptor[]) {
    this.root = root
    this.fields = fields
  }

  /** The paths of the generated fields, outside lists. A block field for any other path warns. */
  get known(): Set<string> {
    const known = new Set<string>()
    const walk = (list: readonly FieldDescriptor[]) => {
      for (const field of list) {
        known.add(field.path)
        if (field.kind === 'object') walk(field.fields ?? [])
      }
    }
    walk(this.fields())
    return known
  }

  /** A block field takes the place of the generated field at `path`. */
  claim(path: string): void {
    this.claimed = new Set(this.paths.add(path))
  }

  /** The generated field at `path` renders again. */
  release(path: string): void {
    this.paths.delete(path)
    this.claimed = new Set(this.paths)
  }

  /** Whether a block field replaces the field at `path`. */
  has = (path: string): boolean => this.claimed.has(path)

  /** The element where the block field for `path` renders. */
  target = (path: string): Element | undefined => this.targets.get(path)

  /** The place of a replaced field: the block field renders into it. */
  slot = modifier((element: Element, [path]: [string]) => {
    this.targets = new Map(this.slots.set(path, element))
    return () => {
      this.slots.delete(path)
      this.targets = new Map(this.slots)
    }
  })
}

/** The args of a block field, `<s.Field @for>`: the args of a Formwright field that it passes on. */
export interface OverrideArgs {
  for: string
  label?: string
  hint?: string
  placeholder?: string
  required?: boolean
  control?: unknown
  options?: readonly unknown[]
  storeKey?: boolean
  optionKey?: unknown
  optionLabel?: unknown
  format?: unknown
}

interface OverrideSignature {
  Args: OverrideArgs & { overrides: Overrides }
}

/**
 * `<s.Field @for="address">`: replaces the generated field at that path. It renders a Formwright
 * field of the root form, in the place of the generated one. The other fields stay as they are.
 */
class Override extends Component<OverrideSignature> {
  constructor(owner: Owner, args: OverrideSignature['Args']) {
    super(owner, args)
    if (!args.overrides.known.has(args.for)) {
      devWarn(`SchemaForm: no property '${args.for}' in the schema`)
    }
    args.overrides.claim(args.for)
  }

  get Field(): Loose {
    return this.args.overrides.root.Field as Loose
  }

  willDestroy(): void {
    super.willDestroy()
    this.args.overrides.release(this.args.for)
  }

  <template>
    {{#let (@overrides.target @for) as |target|}}
      {{#if target}}
        {{#in-element target insertBefore=null}}
          <this.Field
            @for={{@for}}
            @label={{@label}}
            @hint={{@hint}}
            @placeholder={{@placeholder}}
            @required={{@required}}
            @control={{@control}}
            @options={{@options}}
            @storeKey={{@storeKey}}
            @optionKey={{@optionKey}}
            @optionLabel={{@optionLabel}}
            @format={{@format}}
          />
        {{/in-element}}
      {{/if}}
    {{/let}}
  </template>
}

/** The signature of `<SchemaFields>`. */
export interface SchemaFieldsSignature {
  Args: {
    /** The form to render into: what `<Form as |f|>` yields. */
    form: FormParts
    /** The JSON Schema. With `@fields`, the schema is not read. */
    schema?: object
    /** Hints by path. They win over `x-formwright`. */
    hints?: FieldHints
    /** Set by a parent SchemaFields; do not pass them yourself. */
    fields?: readonly FieldDescriptor[]
    overrides?: Overrides
  }
  Blocks: { default: [{ Field: ComponentLike<{ Args: OverrideArgs }> }] }
}

/**
 * The fields of a JSON Schema, inside a form that the app owns. A leaf gets the control of its
 * type, an object a nested form, an array of objects an `f.List`. A block field (`s.Field`)
 * replaces the field at its path.
 */
export default class SchemaFields extends Component<SchemaFieldsSignature> {
  readonly overrides: Overrides

  constructor(owner: Owner, args: SchemaFieldsSignature['Args']) {
    super(owner, args)
    this.overrides = args.overrides ?? new Overrides(args.form, () => this.fields)
    if (!args.fields) fillContainers(args.form.state.model, this.fields)
  }

  /** The fields of the schema. It reads the schema again only when `@schema` or `@hints` change. */
  get fields(): readonly FieldDescriptor[] {
    return this.args.fields ?? cachedFields(this.args.schema ?? {}, this.args.hints)
  }

  get Field(): Loose {
    return this.args.form.Field as Loose
  }

  get NestedForm(): Loose {
    return this.args.form.Form as Loose
  }

  get List(): Loose {
    return this.args.form.List as Loose
  }

  modelOf = (key: string): unknown => get(this.args.form.state.model, key)

  controlOf = (field: FieldDescriptor): string => pickControl(field.controls)

  isChoice = (field: FieldDescriptor): boolean => CHOICES.has(this.controlOf(field))

  optionsOf = (field: FieldDescriptor): readonly unknown[] | undefined =>
    this.isChoice(field) ? field.options : undefined

  storeKeyOf = (field: FieldDescriptor): boolean | undefined =>
    this.isChoice(field) && field.options ? true : undefined

  isKind = (field: FieldDescriptor, kind: FieldDescriptor['kind']): boolean => field.kind === kind

  /** A new item for a list: the defaults of its fields. */
  addFor = (field: FieldDescriptor) => () => {
    const item: Record<string, unknown> = {}
    for (const child of field.fields ?? []) {
      const value = child.schema['default']
      if (child.kind === 'list') item[child.key] = []
      else if (child.kind === 'object') item[child.key] = {}
      else if (value !== undefined) item[child.key] = value
    }
    return item
  }

  <template>
    {{yield (hash Field=(component Override overrides=this.overrides))}}
    {{#each this.fields key="path" as |field|}}
      {{#if (this.overrides.has field.path)}}
        <div
          class="fw-schema-slot"
          data-test-fw-schema-slot={{field.path}}
          {{this.overrides.slot field.path}}
        ></div>
      {{else if (this.isKind field "object")}}
        <this.NestedForm
          @model={{this.modelOf field.key}}
          @name={{field.key}}
          @scope={{field.key}}
          @legend={{field.label}}
          as |sub|
        >
          <SchemaFields @form={{sub}} @fields={{field.fields}} @overrides={{this.overrides}} />
        </this.NestedForm>
      {{else if (this.isKind field "list")}}
        <this.List @for={{field.key}} @add={{this.addFor field}} @legend={{field.label}} as |l|>
          <l.Item as |item|>
            <SchemaFields @form={{item}} @fields={{field.fields}} @overrides={{this.overrides}} />
            <item.MoveUp />
            <item.MoveDown />
            <item.Remove />
          </l.Item>
          <l.Add />
        </this.List>
      {{else}}
        <this.Field
          @for={{field.key}}
          @label={{field.label}}
          @hint={{field.hint}}
          @placeholder={{field.placeholder}}
          @required={{field.required}}
          @control={{this.controlOf field}}
          @options={{this.optionsOf field}}
          @storeKey={{this.storeKeyOf field}}
        />
      {{/if}}
    {{/each}}
  </template>
}
