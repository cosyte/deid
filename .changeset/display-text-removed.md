---
"@cosyte/deid": patch
---

The display text beside a code is now removed by default and under Safe Harbor, and the code kept: a FHIR `Coding.display` and `CodeableConcept.text`, the text components of an HL7 v2 `CE`, `CWE`, `CNE` or `CF` (`OBX-5` and `NTE-4` included), a C-CDA `displayName` in any namespace and what a body `<originalText>` holds, and a DICOM Long Code Value `(0008,0119)`.

Such text is typed by a person or copied from a local code list, so it can carry a name, a date or a place. Before, FHIR kept a `Coding.display` and handed a `CodeableConcept.text` through, HL7 v2 handed the text of every coded field it kept through, C-CDA kept every `displayName` and the body `<originalText>`, and DICOM kept Long Code Value. Each removal is now a manifest row that carries no value, coded `DEID_DISPLAY_TEXT_REMOVED` (DICOM: a `removed` row and the new `DICOM_LONG_CODE_VALUE_REMOVED` warning, exported as `LONG_CODE_VALUE_REMOVED_CODE`), and each adapter reads its own output back and refuses with `DEID_OUTPUT_INVALID` if any is left.

`DeidOptions` gains `keepDisplayText`. Set under a policy not named `safe-harbor`, it keeps the FHIR, HL7 v2 and C-CDA display text as it arrived and records each keep as `DEID_DISPLAY_TEXT_RETAINED`; under a policy named `safe-harbor` it is refused with `DEID_POLICY_INVALID`. It does not apply to DICOM, where Code Meaning and Long Code Value are always removed. `GenericLocus` gains `displayText`, the marker an adapter sets on such a locus.

What a caller must change: if you rely on display text beside a code in the output, define a policy with its own name (`defineDeidPolicy({ name: "..." })`) and pass it with `keepDisplayText: true`, having checked that the text carries nothing identifying. A DICOM item whose only code was a Long Code Value now keeps its Coding Scheme Designator and no code.
