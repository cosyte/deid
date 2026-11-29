---
"@cosyte/deid": patch
---

`deidentifyFhir` and `deidentifyFhirJson` now keep an R4 `data-absent-reason` extension that is exactly its `url` and a `valueCode` from the fifteen R4 DataAbsentReason codes, instead of blocking it, so a resource that marks a required element as absent (`MessageHeader.source._endpoint`) no longer gets a blocked row for it.

The extension is kept in an element's own `extension` list and on the `_`-sibling of a primitive whose value is written as it arrived. Every other shape is still blocked as every extension value is: a `valueString` or any other value, a code outside the set, an element `id`, a nested extension or any other key beside the code, metadata on the `url` or the code, a look-alike url, the extension in a `modifierExtension` or nested in another extension, and one beside a primitive whose value the pass replaces.

A manifest that had a blocked row for such an extension no longer has it, and the extension's `url` and code are not counted in `unexaminedResiduals`.
