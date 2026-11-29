---
"@cosyte/deid": patch
---

The `@cosyte/x12`, `@cosyte/ncpdp` and `@cosyte/dicom` peer ranges move from `^0.1` to `^0.2.0`, and the bytes, manifest and residuals each adapter returns for the same input are the same as before.

Those three parsers now write a parsed model back as it was read unless asked to normalize it. Our DICOM and NCPDP Telecom adapters ask for the normalized form, which is what they wrote before. For NCPDP Telecom that also means the serializer never hands back text the parser read in place of the de-identified fields.

What a caller must change: install `@cosyte/x12`, `@cosyte/ncpdp` or `@cosyte/dicom` at 0.2.0 or later beside this release. A `DeidError` that stands in for a parser's error carries that parser's code on `parserCode`, so it now reads the parser's renamed code: `DICOM_NOT_PART_10` for `NOT_DICOM_PART_10`, `DICOM_INVALID_FILE_META` for `INVALID_FILE_META`, `DICOM_UNSUPPORTED_TRANSFER_SYNTAX` for `UNSUPPORTED_TRANSFER_SYNTAX`, `DICOM_EMPTY_INPUT` and `NCPDP_TELECOM_EMPTY_INPUT` for `EMPTY_INPUT`, and, from the DICOM Annex E pass, `DICOM_DEIDENT_INVALID_OPTIONS` for `INVALID_OPTIONS` and `DICOM_DEIDENT_UNSUPPORTED_TRANSFER_SYNTAX` for `UNSUPPORTED_TRANSFER_SYNTAX`. Compare `parserCode` with the new names.
