# Translation

Formwright's own strings are English by default. They include the Submit and Reset buttons and
the ✓ and ✕ of a confirmed field. They also include the file upload's prompts and the rich-text
toolbar. Register one translator, and every one of these strings goes through it, in every
Formwright package.

## Registering a translator

A translator is an object with a `locale` and a `t` function. This is the
[msgid](https://github.com/joegaudet/msgid) contract. Formwright looks it up as `translator:main`
on the owner, so register it in an instance initializer. msgid has an adapter for each common
i18n library (`pnpm add msgid`). This example uses ember-intl:

```ts
// app/instance-initializers/translator.ts
import type ApplicationInstance from '@ember/application/instance'
import { intl } from 'msgid/intl'

export function initialize(owner: ApplicationInstance) {
  owner.register('translator:main', intl(owner.lookup('service:intl')), { instantiate: false })
}

export default { initialize }
```

The other adapters take your library's instance the same way:

| i18n library                       | Adapter                                 |
| ---------------------------------- | --------------------------------------- |
| gettext (`.po` files)              | `gettext(catalog)` from `msgid/gettext` |
| i18next                            | `i18next(i18n)` from `msgid/i18next`    |
| FormatJS, react-intl or ember-intl | `intl(intl)` from `msgid/intl`          |
| Lingui                             | `lingui(i18n)` from `msgid/lingui`      |

Each adapter falls back to the English for a message that its catalog lacks. It does the same
for a message that is an empty string. So you can translate one string at a time. The locale is
the library's own (ember-intl's `primaryLocale` is tracked). So a change of locale re-renders
every string.

`t` receives a message and the placeholder values. The message has a stable `id`
(`formwright.form.submit`) and an English `message` (`Submit`, with `{name}` placeholders). It
also has a `description` for translators. For your own translator, use `format(message, values)`
from `@ember-formwright/ember`. It returns the English text.

Libraries that follow the same contract, such as ember-joinery, read the same `translator:main`,
so one registration translates them all.

<div class="callout">

Without a translator, nothing changes: every string is the English it always was.

</div>

## Changing one string

An argument takes priority over the translator. Use one to change a string in one place:

| Where                         | Arguments                                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `<f.Submit>`, `<f.Reset>`     | `@text`, or a block                                                                                                                        |
| `<f.Field>`                   | `@applyLabel`, `@cancelLabel`: the accessible names of ✓ and ✕                                                                             |
| file upload's `field.Control` | `@prompt`, `@dropLabel`, `@dropHint`, `@retryLabel`; `@removeLabel`, `@uploadingLabel` and `@rejectedLabel` take a function of the name(s) |
| rich text's `field.Control`   | `@toolbarLabel`, and `@toolLabels`, by tool: `{ bold: 'Strong' }`                                                                          |

<Example @name="translation" @title="Labels in your own words" />

## Catalogs

Each package exports its messages at `./messages`, and msgid's CLI builds a catalog from them.
Validation messages come from your validator. See [Catalogs](catalogs.md).

## Testing

`@ember-formwright/test-support` has a pseudo-locale translator. It wraps each string in `⟦ ⟧`
and adds accents to it. So you can see a string that skipped the translator.

```ts
import { FormHarness, registerTranslator, pseudoTranslator } from '@ember-formwright/test-support'

class SignupHarness extends FormHarness {
  get submitText() {
    return this.element.querySelector('[data-test-fw-submit]')?.textContent?.trim()
  }
}

test('every string is translated', async function () {
  registerTranslator(pseudoTranslator) // before render
  await render(<template><SignupForm /></template>)
  await new SignupHarness().read('submitText').should.equal('⟦Śũƀɱĩţ⟧')
})
```
