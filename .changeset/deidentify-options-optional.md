---
"@cosyte/deid": patch
---

`deidentify(model)` now takes its options argument as optional: called with a model alone, it applies the built-in Safe Harbor policy, exactly as `deidentify(model, {})` does; before, the second argument was required, and leaving it out threw a `TypeError`.

A keyed policy still needs a key context, and still refuses with `DEID_NO_KEY` without one.
