---
"@cosyte/deid": patch
---

Input that a format's parser refuses now throws this package's own error, which carries no bytes of the input, in place of the parser's error, which could carry a patient's name.

That error is a `DeidError` carrying the new fatal code `DEID_INPUT_UNPARSEABLE`.

Before, `deidentifyDicomBuffer` let `@cosyte/dicom`'s `DicomParseError` through, and its `snippet` held 16 raw bytes of the file, so a caller who logged the error could log a patient's name. `deidentifyHl7String` and `deidentifyX12String` did the same with a `snippet` holding the first characters of the input, and `deidentifyTelecomString`, `deidentifyFhirJson` and `deidentifyCcda` let their parser's own error class through. Now each throws a `DeidError` with a fixed message and no `cause`. Its new `parserCode` field holds the parser's code (such as `NOT_DICOM_PART_10` or `NO_MSH_SEGMENT`) when that code is one the parser publishes, and from `deidentifyDicomBuffer` its new `byteOffset` field holds where in your buffer the parser stopped, when the parser counted it from the start of the buffer.

When `@cosyte/dicom`'s Annex E pass refuses, `deidentifyDicom` and `deidentifyDicomBuffer` now throw a `DeidError` too: `DEID_FORMAT_UNSUPPORTED` for an object under a JPIP Referenced Transfer Syntax, and `DEID_POLICY_INVALID` for a `uidRoot` the pass cannot use, in place of its `DeidentifyError`.

What a caller must change: a handler that caught `DicomParseError`, `DeidentifyError`, `Hl7ParseError`, `X12ParseError`, `NcpdpTelecomParseError`, `FhirCodecError` or `CcdaParseError` from one of these functions now catches `DeidError` and branches on `err.code` (`DEID_INPUT_UNPARSEABLE`, `DEID_FORMAT_UNSUPPORTED` or `DEID_POLICY_INVALID`), reading `err.parserCode` where it branched on the parser's code. Code that read `err.snippet` gets nothing in its place: call the parser yourself on the same input to see its diagnostic, and treat that snippet as patient data.
