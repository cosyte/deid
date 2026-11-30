---
"@cosyte/deid": patch
---

`deidentifyFhirJson`, and `deidentifyFhir` given `parseIssues`, now record a blocked manifest row with no value for each key of a primitive's `_`-sibling that `@cosyte/fhir` drops for not modelling it, at that key (`Patient._birthDate.extension`); before, the drop had no row.

Such a key is an `extension` given as one object rather than a list, an `id` that is not a string, or any other key. The output is unchanged: the reader never carried the dropped key. A key the `Element` type does not define is written as the withheld token at its place.
