---
"@cosyte/deid": patch
---

The X12 adapter reads its 005010 code lists through a lookup that now sits beside the adapter, while the generated module holds only the lists; nothing a call to `deidentifyX12` or `deidentifyX12String` returns changes.
