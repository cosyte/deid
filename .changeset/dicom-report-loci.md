---
"@cosyte/deid": patch
---

The DICOM adapter no longer copies a tag from `@cosyte/dicom`'s report into a manifest locus unless it has the shape of a tag.

- **What changed.** `deidentifyDicom` and `deidentifyDicomBuffer` used to print a removed private tag, a tag in a sequence-context path and an attribute tag into the manifest exactly as the report gave them, even when one was not a tag at all: a private element a hand-built dataset keyed `0009` followed by a name produced a manifest row carrying that name. Each one is now held to the shape `@cosyte/dicom` composes: eight hex digits, an odd group for a private tag, and `TAG[index]` for a context segment. One that fails reads `<withheld>[n]`, where `n` is the position of its entry in the report, so two refused entries never share a row (`<withheld>[0] PrivateTag`, `<withheld>[1]/(0010,0010) Patient's Name`).
- **Residuals and refusals.** A tag the adapter reads off the returned dataset itself, in an `unexaminedResiduals` locus or in a `DEID_POSITIONS_UNENUMERABLE` message, now reads `<withheld>` when it is not eight hex digits, flagged `locusWithheld` in a residual, rather than being printed as given.
- **What stays the same.** Every locus from a well-formed file is unchanged. The shapes admit hex digits, so a tag a malformed file fabricated from four bytes of a value is still printed, as those bytes in hex: `@cosyte/dicom` documents that on its report, and no shape test can tell it from a real tag.
