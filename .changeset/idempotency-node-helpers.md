---
'@ember-formwright/idempotency': minor
'@ember-formwright/idempotency-conformance': minor
---

Add the parts that the Node.js middlewares share. `readNodeBody` reads the raw body and puts it back on the stream. `captureNodeResponse` saves what the handler writes, and `writeNodeResponse` writes a saved response. `logEvents(logger)` sends each event to the logger of a framework, and `userId(user)` reads the id of a user. The engine adds `protects(method)`, `maxBodyBytes`, `maxResponseBytes`, and `required` on a request. The conformance package exports `fetchRequest` and `sendResponse` for an app on a Node.js framework.
