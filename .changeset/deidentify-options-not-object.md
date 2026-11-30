---
"@cosyte/deid": patch
---

`deidentify(model, options)` now refuses an `options` argument that is not an object (`null`, a string, a number) with a `DeidError` whose code is `DEID_POLICY_INVALID`, where a `null` used to throw a native `TypeError` with no code and a string or a number was read as no options at all.

What a caller must change: a call that passes `null`, a string or a number as `options` passes an options object instead, or leaves the argument out for the built-in Safe Harbor policy.
