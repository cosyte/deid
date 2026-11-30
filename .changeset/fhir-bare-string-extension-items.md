---
"@cosyte/deid": patch
---

`deidentifyFhir` and `deidentifyFhirJson` now record a blocked manifest row for a bare string or a nested list among the objects of an extension list (`Patient.extension[0]`, also on a kept address part's `_state`), which they removed with no row before, and write one row rather than two for a bare string in an `address` list that also holds an object.

For that `address` list, the row kept at the bare string's position is the blocked `OTHER_UNIQUE_ID` row, and the `GEOGRAPHIC` row that was also written there is dropped, so a manifest holds one fewer `GEOGRAPHIC` row for each such item. The output is unchanged: each such item was already removed.
