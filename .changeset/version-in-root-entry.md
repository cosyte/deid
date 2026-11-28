---
"@cosyte/deid": patch
---

`VERSION` is now declared in the root entry instead of being re-exported from an internal module, and its doc comment says the release's `version` script writes it from `package.json`. Its value, its `string` type, and the import (`import { VERSION } from "@cosyte/deid"`) are unchanged.
