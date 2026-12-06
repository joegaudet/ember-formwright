import type { Message } from './i18n.ts'

/** Every built-in string of @ember-formwright/ember, for translation catalogs. */
export const messages = {
  submit: { id: 'formwright.form.submit', message: 'Submit', description: 'The submit button' },
  reset: {
    id: 'formwright.form.reset',
    message: 'Reset',
    description: 'The button that discards unsaved changes',
  },
  apply: {
    id: 'formwright.field.apply',
    message: 'Apply',
    description: 'Accessible name of the button that applies a pending field change',
  },
  cancel: {
    id: 'formwright.field.cancel',
    message: 'Cancel',
    description: 'Accessible name of the button that discards a pending field change',
  },
  keyReused: {
    id: 'formwright.form.keyReused',
    message: 'This form changed since the last try. Submit again.',
    description: 'Form error: a retry sent changed data',
  },
  listAdd: {
    id: 'formwright.list.add',
    message: 'Add',
    description: 'The button that adds an item to a list',
  },
  listRemoveText: {
    id: 'formwright.list.removeText',
    message: 'Remove',
    description: 'The visible text of the button that removes an item of a list',
  },
  listRemove: {
    id: 'formwright.list.remove',
    message: 'Remove item {number}',
    description: 'Accessible name of the button that removes item {number} of a list',
  },
  listUp: {
    id: 'formwright.list.up',
    message: 'Move item {number} up',
    description: 'Accessible name of the button that moves item {number} of a list up',
  },
  listDown: {
    id: 'formwright.list.down',
    message: 'Move item {number} down',
    description: 'Accessible name of the button that moves item {number} of a list down',
  },
} satisfies Record<string, Message>
