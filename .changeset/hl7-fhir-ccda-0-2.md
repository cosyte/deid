---
"@cosyte/deid": patch
---

The `@cosyte/hl7`, `@cosyte/fhir` and `@cosyte/ccda` peer ranges now admit the 0.2 line beside 0.1, and with 0.2 installed each adapter returns the same bytes, manifest and residuals for the same input as with the latest 0.1 release of its parser.

`@cosyte/fhir` 0.2 spells every code with a `FHIR_` prefix. The parse issue `deidentifyFhirJson` reads for a `_`-sibling the reader dropped beside a structure is now matched in both spellings (`MISPLACED_PRIMITIVE_EXTENSION` and `FHIR_MISPLACED_PRIMITIVE_EXTENSION`), so that drop still gets its blocked manifest row with 0.2 installed, and so does an issue a caller passes as `parseIssues`.

The manifest names an HL7 v2 repetition counted from 0 (`PID-3[0]`) on either line, while `@cosyte/hl7` 0.2 counts a dot-path repetition from 1; the installation guide says how to read one with the other.

A `DeidError` that stands in for a parser's error carries that parser's code on `parserCode`. With `@cosyte/hl7`, `@cosyte/fhir` or `@cosyte/ccda` 0.2 installed, that is the parser's 0.2 name for the code, such as `HL7_NO_MSH_SEGMENT` for `NO_MSH_SEGMENT`, `FHIR_MALFORMED_JSON` for `MALFORMED_JSON`, or `CCDA_NOT_WELL_FORMED_XML` for `NOT_WELL_FORMED_XML`; the parsers' own release notes list every rename.
