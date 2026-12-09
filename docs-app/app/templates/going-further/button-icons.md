# Button icons

Each built-in button of Formwright has a role. Give an icon for a role once, and every form of
your app shows it. One argument changes the icon of one button.

## The roles

| Role          | Button                                          | Built-in icon   |
| ------------- | ----------------------------------------------- | --------------- |
| `submit`      | `<f.Submit>`                                    | none            |
| `reset`       | `<f.Reset>`                                     | none            |
| `commit`      | The ✓ of a confirmed field                      | a check         |
| `cancel`      | The ✕ of a confirmed field                      | a cross         |
| `list-add`    | `<l.Add>`                                       | none            |
| `list-remove` | `<item.Remove>`                                 | none            |
| `list-up`     | `<item.MoveUp>`                                 | none            |
| `list-down`   | `<item.MoveDown>`                               | none            |
| `file-remove` | Remove a file (`@ember-formwright/file-upload`) | the × character |
| `file-retry`  | Retry an upload                                 | none            |

## Registering the icons

An icon is a component that renders an SVG element. Formwright gives it the class `fw-icon` and
`aria-hidden="true"`. The words of the button stay its accessible name. Register the icons in an
instance initializer, as you register a translator:

```ts
// app/instance-initializers/button-icons.ts
import type ApplicationInstance from '@ember/application/instance'
import { registerButtonIcons } from '@ember-formwright/ember'
import { Save, Undo2, Plus, Trash2 } from 'my-app/icons'

export function initialize(owner: ApplicationInstance) {
  registerButtonIcons(owner, {
    submit: Save,
    reset: Undo2,
    'list-add': Plus,
    'list-remove': Trash2,
  })
}

export default { initialize }
```

A role without an icon shows its built-in icon, or none.

## One button

`@icon` on `<f.Submit>`, `<f.Reset>` or `<f.Button>` wins over the registered icon:

<Example @name="button-icons" @title="Icons beside the words" />

## Your own buttons

Use `ButtonIcon` in a button that you write. It follows the same rule: `@icon`, then the
registered icon of `@role`, then the built-in icon.

```gts
import { ButtonIcon } from '@ember-formwright/ember'

<template>
  <button type="button"><ButtonIcon @role="list-add" />Add a line</button>
</template>
```

## Testing

`registerButtonIcons(icons)` from `@ember-formwright/test-support` registers icons for one test.
