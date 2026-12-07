import type { Message } from '@ember-formwright/ember'

/**
 * Every built-in string of @ember-formwright/json-schema, for translation catalogs. Placeholders
 * get the value of the schema keyword: `{limit}` is the `minLength` of a field, for example.
 */
export const messages = {
  required: {
    id: 'formwright.jsonSchema.required',
    message: 'Required',
    description: 'A required field has no value',
  },
  minLength: {
    id: 'formwright.jsonSchema.minLength',
    message: 'Enter {limit} character or more',
    plural: 'Enter {limit} characters or more',
    description: 'The text is shorter than minLength ({limit})',
  },
  maxLength: {
    id: 'formwright.jsonSchema.maxLength',
    message: 'Enter {limit} character or fewer',
    plural: 'Enter {limit} characters or fewer',
    description: 'The text is longer than maxLength ({limit})',
  },
  minimum: {
    id: 'formwright.jsonSchema.minimum',
    message: 'Enter {limit} or more',
    description: 'The number is less than minimum ({limit})',
  },
  maximum: {
    id: 'formwright.jsonSchema.maximum',
    message: 'Enter {limit} or less',
    description: 'The number is more than maximum ({limit})',
  },
  exclusiveMinimum: {
    id: 'formwright.jsonSchema.exclusiveMinimum',
    message: 'Enter more than {limit}',
    description: 'The number is not more than exclusiveMinimum ({limit})',
  },
  exclusiveMaximum: {
    id: 'formwright.jsonSchema.exclusiveMaximum',
    message: 'Enter less than {limit}',
    description: 'The number is not less than exclusiveMaximum ({limit})',
  },
  multipleOf: {
    id: 'formwright.jsonSchema.multipleOf',
    message: 'Enter a multiple of {limit}',
    description: 'The number is not a multiple of multipleOf ({limit})',
  },
  minItems: {
    id: 'formwright.jsonSchema.minItems',
    message: 'Add {limit} item or more',
    plural: 'Add {limit} items or more',
    description: 'The list has fewer items than minItems ({limit})',
  },
  maxItems: {
    id: 'formwright.jsonSchema.maxItems',
    message: 'Add {limit} item or fewer',
    plural: 'Add {limit} items or fewer',
    description: 'The list has more items than maxItems ({limit})',
  },
  uniqueItems: {
    id: 'formwright.jsonSchema.uniqueItems',
    message: 'Remove the items that are the same',
    description: 'The list has two items that are equal (uniqueItems)',
  },
  pattern: {
    id: 'formwright.jsonSchema.pattern',
    message: 'Enter a value in the correct format',
    description: 'The text does not match the pattern',
  },
  email: {
    id: 'formwright.jsonSchema.format.email',
    message: 'Enter a valid email address',
    description: 'The text is not an email address (format: email)',
  },
  uri: {
    id: 'formwright.jsonSchema.format.uri',
    message: 'Enter a valid URL',
    description: 'The text is not a URL (format: uri)',
  },
  date: {
    id: 'formwright.jsonSchema.format.date',
    message: 'Enter a valid date',
    description: 'The text is not a date (format: date)',
  },
  dateTime: {
    id: 'formwright.jsonSchema.format.dateTime',
    message: 'Enter a valid date and time',
    description: 'The text is not a date and time (format: date-time)',
  },
  time: {
    id: 'formwright.jsonSchema.format.time',
    message: 'Enter a valid time',
    description: 'The text is not a time (format: time)',
  },
  format: {
    id: 'formwright.jsonSchema.format',
    message: 'Enter a valid {format}',
    description: 'The text does not match a format that has no message of its own ({format})',
  },
  typeString: {
    id: 'formwright.jsonSchema.type.string',
    message: 'Enter a text value',
    description: 'The value is not a string',
  },
  typeNumber: {
    id: 'formwright.jsonSchema.type.number',
    message: 'Enter a number',
    description: 'The value is not a number',
  },
  typeInteger: {
    id: 'formwright.jsonSchema.type.integer',
    message: 'Enter a whole number',
    description: 'The value is not an integer',
  },
  typeBoolean: {
    id: 'formwright.jsonSchema.type.boolean',
    message: 'Choose yes or no',
    description: 'The value is not a boolean',
  },
  choice: {
    id: 'formwright.jsonSchema.choice',
    message: 'Choose one of the options',
    description: 'The value is not one of enum, or not the const',
  },
  not: {
    id: 'formwright.jsonSchema.not',
    message: 'Enter a different value',
    description: 'The value matches a schema in not',
  },
  oneOf: {
    id: 'formwright.jsonSchema.oneOf',
    message: 'The value matches more than one option',
    description: 'The value matches two or more branches of oneOf',
  },
  branch: {
    id: 'formwright.jsonSchema.branch',
    message: 'Type',
    description: 'The label of the control that picks the branch of a oneOf or anyOf',
  },
  invalid: {
    id: 'formwright.jsonSchema.invalid',
    message: 'Enter a valid value',
    description: 'A rule with no message of its own fails',
  },
} satisfies Record<string, Message>
