---
"@cosyte/deid": patch
---

The `@cosyte/x12`, `@cosyte/ncpdp` and `@cosyte/dicom` peer ranges now admit the 0.2 line beside 0.1, and the bytes, manifest and residuals each adapter returns for the same input are the same on either line.

Those three parsers' 0.2 releases write a parsed model back as it was read unless asked to normalize it. Our DICOM and NCPDP Telecom adapters ask for the normalized form, which is what they wrote before. For NCPDP Telecom that also means the serializer never hands back text the parser read in place of the de-identified fields.

A `DeidError` that stands in for a parser's error carries that parser's code on `parserCode`. With `@cosyte/dicom` or `@cosyte/ncpdp` 0.2 installed, that is the parser's 0.2 name for the code, such as `DICOM_NOT_PART_10` for `NOT_DICOM_PART_10`, `DICOM_DEIDENT_INVALID_OPTIONS` for `INVALID_OPTIONS`, or `NCPDP_TELECOM_EMPTY_INPUT` for `EMPTY_INPUT`; the parsers' own release notes list every rename.
