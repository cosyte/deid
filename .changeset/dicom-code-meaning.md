---
"@cosyte/deid": patch
---

`deidentifyDicom` and `deidentifyDicomBuffer` now remove every Code Meaning `(0008,0104)` the Basic Profile would keep, such as the text in a Procedure Code Sequence item, where before that free text reached the output under every policy, Safe Harbor included.

PS3.15 Table E.1-1 has no row for Code Meaning, nor for sequences such as Procedure Code Sequence, Requested Procedure Code Sequence or Anatomic Region Sequence, so the delegated Annex E pass kept their items whole, and a name, a date or a place typed into a Code Meaning was kept and counted only in `unexaminedResiduals`. Each Code Meaning is now removed at any depth, recorded `removed` in the manifest under its own position, and named by the new `DICOM_CODE_MEANING_REMOVED` warning, exported as `CODE_MEANING_REMOVED_CODE`. Each Code Value and Coding Scheme Designator is kept, so a reader looks the meaning up from the code. An item without its Code Meaning no longer meets the Code Sequence Macro, where Code Meaning is Type 1. A coded list the profile removes is still removed whole, and no Annex E option keeps a Code Meaning. A Code Meaning found in the returned dataset or in the bytes read back, outside the run's own De-identification Method Code Sequence, refuses the pass with `DEID_OUTPUT_INVALID`.
