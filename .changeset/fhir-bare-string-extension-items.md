---
"@cosyte/deid": patch
---

`deidentifyFhir` and `deidentifyFhirJson` now record a blocked manifest row for a bare string or a nested list among the objects of an extension list (`Patient.extension[0]`, also on a kept address part's `_state`), which they removed with no row before, and write one row rather than two for a bare string in an `address` list that also holds an `Address`.

The output is unchanged: each such item was already removed.
