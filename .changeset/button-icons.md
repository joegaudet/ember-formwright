---
'@ember-formwright/ember': minor
'@ember-formwright/file-upload': minor
'@ember-formwright/test-support': minor
---

Icons for the built-in buttons. Each button has a role (`submit`, `reset`, `commit`, `cancel`,
`list-add`, `list-remove`, `list-up`, `list-down`, `file-remove`, `file-retry`). Register one
icon for each role with `registerButtonIcons(owner, icons)`, and every form shows it. `@icon` on
`<f.Submit>`, `<f.Reset>` or `<f.Button>` changes one button. `ButtonIcon` draws the same icon
in a button that you write. Without registered icons, nothing changes.
