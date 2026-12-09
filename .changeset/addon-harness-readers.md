---
'@ember-formwright/file-upload': patch
'@ember-formwright/tiptap': patch
'@ember-formwright/power-calendar': patch
---

The harnesses of the controls read more without raw DOM queries. `FileUploadHarness` has `prompt`, `dropText`, `acceptText`, `isDragging`, `progressLabel`, `canRemove`, `sizeOf()`, `kindOf()`, `dragEnter()`, `dragLeave()` and `clickDropzone()`. `RichTextHarness` has `toolbarLabel`, `toolLabels` and `toolGroupCount`. `DatePickerHarness` has `isDaySelected()` and `isRangeStart()`.
