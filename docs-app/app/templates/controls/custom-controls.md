# Custom controls

A control is any component that renders `@value` and calls `@onChange(newValue)`. In Ember's
terms, it is any
[invokable](https://guides.emberjs.com/release/typescript/core-concepts/invokables/) whose args
fit. Formwright gives it the rest: an id for the label, disabled/readonly/required,
`aria-invalid` and the options. The control also takes part in the form's dirty state,
validation and reset.

## The contract

```ts
import type { ControlSignature } from '@ember-formwright/ember'

// ControlSignature<Value, Extra, Element>. Every control receives the wiring:
//   id          put it on the focusable element; the label points at it
//   name, type  the field's full path, and the control name it was given
//   value       the value at the path: a Value, or null or undefined
//   onChange    call it with the new value
//   disabled, readonly, required, invalid, describedBy, placeholder, label, callout
// and the args of its own, `Extra`:
class Stepper extends Component<ControlSignature<number, { step?: number }>> {}
```

`Value` is what the control stores. A field accepts only a control whose `Value` its path can
hold. For example, `Stepper` fits a `number` path, but not a `string` one. The field takes the
control's own args where it passes them on (`@options`, `@min`, `@max`, `@step`, `@maxLength`,
`@currency`, …). Any other arg goes through the yielded `Control`:

```gts
<f.Field @for="phone" @control="masked" as |field|>
  <field.Control @mask={{phoneMask}} />
</f.Field>
```

A field checks only the signature. So a control can be a class, a template-only component, or a
component with some args already bound:

```gts
import type { TOC } from '@ember/component/template-only'

const Shout = <template>…</template> as TOC<ControlSignature<string>>

<f.Field @for="name" @control={{Shout}} />
<f.Field @for="seats" @control={{Stepper}} />
<f.Field @for="seats" @control={{component Stepper step=5}} />
```

The yielded `Control` is an invokable too, and it is already connected to the field. Pass it to
your own component with the `BoundControl` type. `BoundControl<ControlSignature<number>>` narrows
it to one control's args:

```gts
import type { BoundControl } from '@ember-formwright/ember'

const Framed = <template><div class="frame"><@control /></div></template> as TOC<{
  Args: { control: BoundControl }
}>

<f.Field @for="name" as |field|><Framed @control={{field.Control}} /></f.Field>
```

## Use it: pass it, or register it

Pass the component to `@control`. Or register it once under a name, then use the name
everywhere. If it renders several inputs (like radios), register it with `{ group: true }`. Its
field then renders a `<fieldset>` whose `<legend>` is the label.

<Example @name="custom-rating" @title="A star rating" />

```ts
import { registerControl, type ControlSignature } from '@ember-formwright/ember'

registerControl('rating', StarRating, { group: true }) // then @control="rating"

// Declare the name too, so @control="rating" is typed: which paths it fits, which args it takes.
declare module '@ember-formwright/ember' {
  interface FormwrightControls {
    rating: ControlSignature<number>
  }
}
```

The **Test** tab shows the test side: a `RatingHarness` that subclasses `FieldHarness`, so
tests can call `feedback.quality.rate(5)`.

`registerControl` checks a declared name's component against its signature. A name that you
declare here replaces the built-in control of that name.

Some controls store whatever their path holds, as a select stores its options. Declare such a
control in `FormwrightChoiceControls<T>` instead. `T` is the value at the field's path:

```ts
import type { ControlSignature, ItemOf, OptionArgs } from '@ember-formwright/ember'

declare module '@ember-formwright/ember' {
  interface FormwrightChoiceControls<T> {
    // One option; null when cleared.
    combobox: ControlSignature<NonNullable<T> | null, OptionArgs<NonNullable<T>>>
    // Several: the path is a list.
    tags: ControlSignature<ItemOf<T>[], OptionArgs<ItemOf<T>>>
  }
}
```

The add-on packages declare their default names (`phone`, `file`, `date-picker`, …). If you
register one under another name, declare that name yourself.

## One field, a whole object

A control can edit an object. This one binds `{ min, max }` at a single path. ember-foxy-forms'
composite fields (an array `@for` with `@withMapping`) translate to this.

<Example @name="custom-price-range" @title="A price range" />

## More ideas

The original ember-foxy-forms docs showed an image picker, a map, a rich-text editor and a JSON
editor. Each one uses the same recipe:

1. Wrap the widget in a component with `ControlSignature<YourValue, YourArgs>`. Declare the
   name that you register it under.
2. Put `@id` on its focusable element, or on the first one for a group.
3. Call `@onChange` whenever the widget's value changes. If the widget fires many events for
   each edit, debounce here. Or let `@requireConfirm` hold the value until the user applies it.
4. Give it a harness: a `FieldHarness` subclass with getters and actions that match how a
   user operates it.

<div class="callout">

**Coming from ember-foxy-forms**

ember-foxy-forms found controls by name in `app/components/form-controls/` (`<name>`,
`<name>-control` or `ff-<name>`). Formwright does not resolve components by name. Call
`registerControl`, or pass the component.

</div>
