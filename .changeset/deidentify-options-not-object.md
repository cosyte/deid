---
"@cosyte/deid": patch
---

Every entry point now refuses an `options` argument that is not an object (`null`, a string, a number) with a `DeidError` whose code is `DEID_POLICY_INVALID`, before it reads anything; a `null` used to throw a native `TypeError` and a string or a number was read as no options.

The entry points are `deidentify`, `deidentifyHl7`, `deidentifyHl7String`, `deidentifyFhir`, `deidentifyFhirJson`, `deidentifyX12`, `deidentifyX12String`, `deidentifyTelecom`, `deidentifyTelecomString`, `deidentifyCcda`, `deidentifyDicom` and `deidentifyDicomBuffer`. The message carries no part of the value.

What a caller must change: a call that passes `null`, a string or a number as `options` passes an options object instead, or leaves the argument out for the built-in Safe Harbor policy.
