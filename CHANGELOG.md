# Changelog

## 0.2.21

### Patch Changes

- 9dc5a2a: Every entry point now refuses an `options` argument that is not an object (`null`, a string, a number) with a `DeidError` whose code is `DEID_POLICY_INVALID`, before it reads anything; a `null` used to throw a native `TypeError` and a string or a number was read as no options.

  The entry points are `deidentify`, `deidentifyHl7`, `deidentifyHl7String`, `deidentifyFhir`, `deidentifyFhirJson`, `deidentifyX12`, `deidentifyX12String`, `deidentifyTelecom`, `deidentifyTelecomString`, `deidentifyCcda`, `deidentifyDicom` and `deidentifyDicomBuffer`. The message carries no part of the value.

  What a caller must change: a call that passes `null`, a string or a number as `options` passes an options object instead, or leaves the argument out for the built-in Safe Harbor policy.

- 9dc5a2a: `deidentifyFhir` and `deidentifyFhirJson` now record a blocked manifest row for a bare string or a nested list among the objects of an extension list (`Patient.extension[0]`, also on a kept address part's `_state`), which they removed with no row before, and write one row rather than two for a bare string in an `address` list that also holds an object.

  For that `address` list, the row kept at the bare string's position is the blocked `OTHER_UNIQUE_ID` row, and the `GEOGRAPHIC` row that was also written there is dropped, so a manifest holds one fewer `GEOGRAPHIC` row for each such item. The output is unchanged: each such item was already removed.

- 9dc5a2a: `deidentifyFhirJson`, and `deidentifyFhir` given `parseIssues`, now record a blocked manifest row with no value for each key of a primitive's `_`-sibling that `@cosyte/fhir` drops for not modelling it, at that key (`Patient._birthDate.extension`); before, the drop had no row.

  Such a key is an `extension` given as one object rather than a list, an `id` that is not a string, or any other key. The output is unchanged: the reader never carried the dropped key. A key the `Element` type does not define is written as the withheld token at its place.

- 9dc5a2a: The X12 adapter reads its 005010 code lists through a lookup that now sits beside the adapter, while the generated module holds only the lists; nothing a call to `deidentifyX12` or `deidentifyX12String` returns changes.

## 0.2.20

### Patch Changes

- 4897577: The `@cosyte/hl7`, `@cosyte/fhir` and `@cosyte/ccda` peer ranges now admit the 0.2 line beside 0.1, and with 0.2 installed each adapter returns the same bytes, manifest and residuals for the same input as with the latest 0.1 release of its parser.

  `@cosyte/fhir` 0.2 spells every code with a `FHIR_` prefix. The parse issue `deidentifyFhirJson` reads for a `_`-sibling the reader dropped beside a structure is now matched in both spellings (`MISPLACED_PRIMITIVE_EXTENSION` and `FHIR_MISPLACED_PRIMITIVE_EXTENSION`), so that drop still gets its blocked manifest row with 0.2 installed, and so does an issue a caller passes as `parseIssues`.

  The manifest names an HL7 v2 repetition counted from 0 (`PID-3[0]`) on either line, while `@cosyte/hl7` 0.2 counts a dot-path repetition from 1; the installation guide says how to read one with the other.

  A `DeidError` that stands in for a parser's error carries that parser's code on `parserCode`. With `@cosyte/hl7`, `@cosyte/fhir` or `@cosyte/ccda` 0.2 installed, that is the parser's 0.2 name for the code, such as `HL7_NO_MSH_SEGMENT` for `NO_MSH_SEGMENT`, `FHIR_MALFORMED_JSON` for `MALFORMED_JSON`, or `CCDA_NOT_WELL_FORMED_XML` for `NOT_WELL_FORMED_XML`; the parsers' own release notes list every rename.

## 0.2.19

### Patch Changes

- e6de970: The display text beside a code is now removed by default and under Safe Harbor, and the code kept: a FHIR `Coding.display` and `CodeableConcept.text`, the text components of an HL7 v2 `CE`, `CWE`, `CNE` or `CF` (`OBX-5` and `NTE-4` included), a C-CDA `displayName` in any namespace and what a body `<originalText>` holds, and a DICOM Long Code Value `(0008,0119)`.

  Such text is typed by a person or copied from a local code list, so it can carry a name, a date or a place. Before, FHIR kept a `Coding.display` and handed a `CodeableConcept.text` through, HL7 v2 handed the text of every coded field it kept through, C-CDA kept every `displayName` and the body `<originalText>`, and DICOM kept Long Code Value. Each removal is now a manifest row that carries no value, coded `DEID_DISPLAY_TEXT_REMOVED` (DICOM: a `removed` row and the new `DICOM_LONG_CODE_VALUE_REMOVED` warning, exported as `LONG_CODE_VALUE_REMOVED_CODE`), and each adapter reads its own output back and refuses with `DEID_OUTPUT_INVALID` if any is left.

  `DeidOptions` gains `keepDisplayText`. Set under a policy not named `safe-harbor`, it keeps the FHIR, HL7 v2 and C-CDA display text as it arrived and records each keep as `DEID_DISPLAY_TEXT_RETAINED`; under a policy named `safe-harbor` it is refused with `DEID_POLICY_INVALID`. It does not apply to DICOM, where Code Meaning and Long Code Value are always removed. `GenericLocus` gains `displayText`, the marker an adapter sets on such a locus.

  What a caller must change: if you rely on display text beside a code in the output, define a policy with its own name (`defineDeidPolicy({ name: "..." })`) and pass it with `keepDisplayText: true`, having checked that the text carries nothing identifying. A DICOM item whose only code was a Long Code Value now keeps its Coding Scheme Designator and no code.

## 0.2.18

### Patch Changes

- 1542cca: `deidentifyDicom` and `deidentifyDicomBuffer` now remove every Code Meaning `(0008,0104)` the Basic Profile would keep, such as the text in a Procedure Code Sequence item, where before that free text reached the output under every policy, Safe Harbor included.

  PS3.15 Table E.1-1 has no row for Code Meaning, nor for sequences such as Procedure Code Sequence, Requested Procedure Code Sequence or Anatomic Region Sequence, so the delegated Annex E pass kept their items whole, and a name, a date or a place typed into a Code Meaning was kept and counted only in `unexaminedResiduals`. Each Code Meaning is now removed at any depth, recorded `removed` in the manifest under its own position, and named by the new `DICOM_CODE_MEANING_REMOVED` warning, exported as `CODE_MEANING_REMOVED_CODE`. Each Code Value and Coding Scheme Designator is kept, so a reader looks the meaning up from the code. An item without its Code Meaning no longer meets the Code Sequence Macro, where Code Meaning is Type 1. A coded list the profile removes is still removed whole, and no Annex E option keeps a Code Meaning. A Code Meaning found in the returned dataset or in the bytes read back, outside the run's own De-identification Method Code Sequence, refuses the pass with `DEID_OUTPUT_INVALID`. A sequence the pass keeps that was sent as UN of a defined length, which the reader cannot look inside, now refuses the pass with `DEID_FORMAT_UNSUPPORTED` where before its items were passed through unread.

## 0.2.17

### Patch Changes

- 2aac034: The `@cosyte/x12`, `@cosyte/ncpdp` and `@cosyte/dicom` peer ranges now admit the 0.2 line beside 0.1, and the bytes, manifest and residuals each adapter returns for the same input are the same on either line.

  Those three parsers' 0.2 releases write a parsed model back as it was read unless asked to normalize it. Our DICOM and NCPDP Telecom adapters ask for the normalized form, which is what they wrote before. For NCPDP Telecom that also means the serializer never hands back text the parser read in place of the de-identified fields.

  A `DeidError` that stands in for a parser's error carries that parser's code on `parserCode`. With `@cosyte/dicom` or `@cosyte/ncpdp` 0.2 installed, that is the parser's 0.2 name for the code, such as `DICOM_NOT_PART_10` for `NOT_DICOM_PART_10`, `DICOM_DEIDENT_INVALID_OPTIONS` for `INVALID_OPTIONS`, or `NCPDP_TELECOM_EMPTY_INPUT` for `EMPTY_INPUT`; the parsers' own release notes list every rename.

## 0.2.16

### Patch Changes

- 8f4ba00: `deidentifyFhir` and `deidentifyFhirJson` now keep an R4 `data-absent-reason` extension that is exactly its `url` and a `valueCode` from the fifteen R4 DataAbsentReason codes, instead of blocking it, so a resource that marks a required element as absent (`MessageHeader.source._endpoint`) no longer gets a blocked row for it.

  The extension is kept in an element's own `extension` list and on the `_`-sibling of a primitive whose value is written as it arrived. Every other shape is still blocked as every extension value is: a `valueString` or any other value, a code outside the set, an element `id`, a nested extension or any other key beside the code, metadata on the `url` or the code, a look-alike url, the extension in a `modifierExtension` or nested in another extension, and one beside a primitive whose value the pass replaces.

  A manifest that had a blocked row for such an extension no longer has it, and the extension's `url` and code are not counted in `unexaminedResiduals`.

## 0.2.15

### Patch Changes

- 1a38297: `deidentify(model)` now takes its options argument as optional: called with a model alone, it applies the built-in Safe Harbor policy, exactly as `deidentify(model, {})` does; before, the second argument was required, and leaving it out threw a `TypeError`.

  A keyed policy still needs a key context, and still refuses with `DEID_NO_KEY` without one.

- 8d5ddf1: The README and the doc comments now describe the output without naming a compliance status.

  The README and the comments on `OUTPUT_LABEL` and the package entry points say the output is labelled as transformed per the configured policy, never "de-identified", and that whether it meets a regulation is always the consumer's determination. No code changes.

- 96001f8: The FHIR R4 and X12 005010 reference tables the `@cosyte/deid/fhir` and `@cosyte/deid/x12` adapters check against moved to one folder inside the package, and their contents are unchanged: every adapter keeps, removes, and blocks exactly what it did before.
- 0235465: The README's Status section now says that every release is a patch, a breaking one included, and that its changelog entry says what a caller must change, so a consumer should pin an exact version; it used to say that a breaking change raises the minor version.

  The install example now uses `npm install --save-exact`.

- 178c924: The six format subpaths (`@cosyte/deid/hl7`, `/ccda`, `/fhir`, `/x12`, `/ncpdp`, and `/dicom`) now resolve their types under TypeScript's older `node10` module resolution, and every CommonJS export is a plain writable property.

  `package.json` now maps each subpath in `typesVersions`, so a project whose `moduleResolution` is `node` or `node10`, which does not read `exports`, gets each subpath's declarations instead of none. Before, the CommonJS build of each entry point exposed the exports it shares with the other entry points (such as `SAFE_HARBOR_CATEGORIES` and `OUTPUT_LABEL`) as getters, so `vi.spyOn` and `jest.spyOn` threw on them; they are now writable data properties, as in a one-file build. The ESM build is unchanged. The tarball now also carries `TRADEMARKS.md`.

- 1fad236: The doc comment of `dateShift` now names the error it throws in the TSDoc form `@throws {DeidError}`, so an editor reads the type from the tag; the sentence still says it is a `DeidError` with code `DEID_NO_KEY`.
- 35eaf1c: `VERSION` is now declared in the root entry instead of being re-exported from an internal module, and its doc comment says the release's `version` script writes it from `package.json`. Its value, its `string` type, and the import (`import { VERSION } from "@cosyte/deid"`) are unchanged.

## 0.2.14

### Patch Changes

- c8925df: The DICOM adapter no longer copies a tag from `@cosyte/dicom`'s report into a manifest locus unless it has the shape of a tag.

  - **What changed.** `deidentifyDicom` and `deidentifyDicomBuffer` used to print a removed private tag, a tag in a sequence-context path and an attribute tag into the manifest exactly as the report gave them, even when one was not a tag at all: a private element a hand-built dataset keyed `0009` followed by a name produced a manifest row carrying that name. Each one is now held to the shape `@cosyte/dicom` composes: eight hex digits, an odd group for a private tag, and `TAG[index]` for a context segment. One that fails reads `<withheld>[n]`, where `n` is the position of its entry in the report, so two refused entries never share a row (`<withheld>[0] PrivateTag`, `<withheld>[1]/(0010,0010) Patient's Name`).
  - **Residuals and refusals.** A tag the adapter reads off the returned dataset itself, in an `unexaminedResiduals` locus or in a `DEID_POSITIONS_UNENUMERABLE` message, now reads `<withheld>` when it is not eight hex digits, flagged `locusWithheld` in a residual, rather than being printed as given.
  - **What stays the same.** Every locus from a well-formed file is unchanged. The shapes admit hex digits, so a tag a malformed file fabricated from four bytes of a value is still printed, as those bytes in hex: `@cosyte/dicom` documents that on its report, and no shape test can tell it from a real tag.

- f4a8afe: The FHIR adapter now removes a Device's serial and lot numbers, identifiers and UDI carrier values as device identifiers, category (M), under Safe Harbor and the Limited Data Set.

  - **What changed in the default output, on purpose.** On a `Device`, alone, contained in another resource or in a `Bundle` entry, these elements are now removed under both presets, each with a `DEID_CATEGORY_REMOVED` row (category (M), transform `redact`) at its locus that carries no value:
    - `serialNumber`, `lotNumber`, `distinctIdentifier`, and the UDI carrier's `deviceIdentifier` and `carrierHRF`. Before, each was kept verbatim under both presets, with no manifest row, counted only in `unexaminedResiduals`.
    - the UDI carrier's `carrierAIDC`. Before, it was removed as embedded content (category (R), `DEID_LOCUS_BLOCKED`), and naming `base64-binary` in `keepEmbeddedContent` kept it. Now it is removed as category (M) whatever kind is kept.
    - every `Device.identifier` value. Before, it was read as a medical record number: removed under Safe Harbor (category (H)), and given a keyed surrogate under the Limited Data Set. Now it is category (M) and removed under both. An identifier under the Social Security number system is still category (G).
  - **What stays the same.** What describes the kind of device is kept: `deviceName`, `modelNumber`, `partNumber`, `type`, `status`, `manufacturer`, and the UDI's `issuer`, `jurisdiction` and `entryType`. A `DeviceDefinition` is not read this way, and an identifier that names a device from another resource (`Observation.device.identifier`) is still read as a medical record number. The same element names on another resource (`Medication.batch.lotNumber`) are not touched.
  - **What a caller changes.** Nothing is required. A caller who relied on a device's serial or lot number, or on a keyed surrogate of a `Device.identifier` under the Limited Data Set, no longer gets one; a custom policy can assign category (M) another transform, which these elements then take. A caller that counts rows by category sees category (M) where it saw (H) for a `Device.identifier` and (R) for a `carrierAIDC`.

- 04e8ee8: The FHIR adapter now removes embedded content it does not read, such as an attachment holding a scanned form, by default, and keeps a kind of it only when the caller names that kind.

  - **What changed in the default output, on purpose.** Under Safe Harbor, the Limited Data Set and every other profile, these elements are now removed, each with a `DEID_LOCUS_BLOCKED` row (category (R)) at its locus that carries no value, at every depth, in choice elements, contained resources and `Bundle` entries. Before, a value that fit its format was kept verbatim and unread, with no manifest row, counted only in `unexaminedResiduals`:
    - every `Attachment.data`, wherever R4 types an `Attachment` (`DocumentReference.content`, `Media.content`, `DiagnosticReport.presentedForm`, `Communication.payload`, a `QuestionnaireResponse` answer, a `Parameters` value);
    - every `Attachment.url`: a link to the attachment's content, or a `data:` url that carries it;
    - `Binary.data` and `Signature.data`;
    - every other element R4 types as `base64Binary` outside an extension: `Attachment.hash`, `AuditEvent.entity.query`, `AuditEvent.entity.detail.valueBase64Binary`, and a `valueBase64Binary` in a `Parameters` value, a `Task` input or output, or an `ElementDefinition`.
  - **What stays the same.** The rest of an `Attachment` (`contentType`, `language`, `title`, `size`, `creation`) is kept as before. An extension's value, a `valueBase64Binary` or a `valueAttachment` among them, was already blocked and still is, and the narrative `div` was already blocked and still is. A `Patient.photo` is removed whole, as before. A `base64Binary` that does not fit its format is blocked, as before.
  - **The opt-in.** `FhirDeidOptions` and `FhirExtractOptions` gain `keepEmbeddedContent`, a list of kinds from the new `FHIR_EMBEDDED_CONTENT_KINDS` (`attachment-data`, `attachment-url`, `binary-data`, `signature-data`, `base64-binary`), with the type `FhirEmbeddedContentKind`. An element of a named kind is kept verbatim and unread, still held to its R4 format, and recorded at its locus with the new disposition code `DEID_EMBEDDED_CONTENT_RETAINED` (disposition `retained`, transform `retain`, category (R)), so every keep shows in the manifest. No kind keeps an extension's value or the narrative. A value in the list that is not a kind keeps nothing.
  - **Core.** `GenericLocus` gains `embeddedContentKept`, the marker an adapter sets on that record. A marked locus must carry an empty value; one that carries a value is blocked rather than kept.
  - **What a caller changes.** A caller who relied on attachment content or an `Attachment.url` surviving the pass adds `keepEmbeddedContent` with the kinds it needs, having checked that what they hold identifies no one. A caller that branches on every disposition code adds `DEID_EMBEDDED_CONTENT_RETAINED`.

- 45f904b: The FHIR adapter now removes an identifier's assigner name, decides every other child of an identifier by its datatype's rule, and no longer writes an emptied element as `{}`.

  - **What changed in the default output, on purpose.** At every `identifier` on every resource, alone, contained in another resource or in a `Bundle` entry, under Safe Harbor and the Limited Data Set:
    - the `assigner`'s `display` is blocked, with a `DEID_LOCUS_BLOCKED` row at its locus that carries no value, as every `Reference.display` is. Before, it was kept verbatim and counted only in `unexaminedResiduals`.
    - the logical id in the `assigner`'s `reference` is replaced, as in every reference; the `assigner`'s own `identifier` goes through the identifier rule (its `value` removed under Safe Harbor, a keyed surrogate under the Limited Data Set, its own `assigner` decided the same way); and the `period` dates are generalized to the year. Before, each was kept verbatim and counted only in `unexaminedResiduals`.
    - the `use`, the `type`, the `system` and the `assigner`'s `type` are kept and counted in `unexaminedResiduals`, as before.
    - a structure or a list the pass left with nothing in it is removed rather than written as `{}`, which R4 does not allow: `udiCarrier: [{}]`, a `Reference` whose only field was its `display`, an extension whose `url` was blocked. An element that arrived empty is removed the same way. With `transformLabels`, a Data Absent Reason still stands in its place where R4 requires the element.
  - **Manifest and residual loci.** The rows and residuals for an identifier's children carry the list index (`Patient.identifier[0].assigner.display`), as every list item's do. The `value` row of a one-item `identifier` list keeps its locus without the index (`Patient.identifier.value`), as before.
  - **What stays the same.** An `Identifier` R4 names other than `identifier` (`masterIdentifier`, `accessionIdentifier`, `preAdmissionIdentifier`, a `valueIdentifier` on a `Task` or a `Parameters`) keeps its `value`, counted in `unexaminedResiduals`; its `assigner.display` was already blocked and its dates already generalized.
  - **What a caller changes.** Nothing is required. A caller who read an assigner's name, an identifier's `period` dates or the assigner's reference id from the output no longer gets them as they arrived. A caller who matched an empty object in the output (`"subject": {}`, `"contact": [{}]`) now finds the element absent. A caller that counts unexamined residuals sees fewer, and sees the new rows in the manifest instead.

- 9221b04: The FHIR adapter now blocks a primitive that does not fit the format FHIR R4 defines for its type, so a name typed where a date, a status or an id belongs is removed.

  - **What changed in the default output, on purpose.** Every primitive the pass keeps is checked against the format the R4 (4.0.1) definitions give its type: the pattern of a `code`, an `id`, a `date`, a `dateTime`, an `instant`, a `time`, a `uri`, a `url`, a `canonical`, an `oid`, a `uuid`, a `base64Binary`, an `integer`, a `positiveInt`, an `unsignedInt`, a `decimal` and a `boolean`, matched against the whole value, and the range of an integer kind (-2147483648 to 2147483647, which `positiveInt` and `unsignedInt` take from `integer`). Before, a value of the right JSON type was passed through whatever it held and counted in `unexaminedResiduals`, under every profile: a name in `effectiveDateTime` or `Observation.issued`, a `meta.versionId` with a space in it, a `Coding.code` with a leading space, an `integer` past its range, a `positiveInt` of 0. Now such a value is removed and recorded as a block at its own locus, with no value, at every depth, in choice elements, contained resources and `Bundle` entries, under Safe Harbor, the Limited Data Set and every other profile.
  - **Required codes.** A `code` at an element R4 binds, required, to a value set R4 defines (`Encounter.status`, `Observation.status`, `Narrative.status`, `Quantity.comparator`, 338 elements across 210 value sets) must now be one of that set's codes, or it is removed and recorded the same way. Fourteen elements are bound to a value set the published definitions do not carry whole (the MIME types at `Attachment.contentType` and eleven others, `Money.currency`, `Composition.confidentiality`); there a code is held to the `code` format alone.
  - **Read in linear time.** Each format is checked by a scan written from R4's pattern for the type and tested to accept exactly what the pattern accepts, never by compiling the pattern: a backtracking engine runs some of R4's patterns (the `base64Binary` one) in time exponential in a short value built to fail at its end. A value of any length is decided in time linear in its length.
  - **One element by its definition's words.** `SampledData.data` must be decimal values, or `E`, `L` and `U`, separated by a single space, as R4 defines it; anything else there is removed and recorded.
  - **Extensions.** An extension's `url` that is not a `uri` by R4's format (one with white space in it) is now removed and recorded at its locus (`Observation.extension[0].url`); before, it was kept. A `url` that is a `uri` is kept verbatim, as before. With `keepPatientAnimal` on, a part of a kept animal `Coding` that does not fit its type is removed and recorded.
  - **A `_`-sibling beside a structure.** `@cosyte/fhir` drops a `_`-sibling written beside an element that is not a primitive (`"_code": { ... }` beside a `CodeableConcept`), so it never reached the output, but it had no manifest row. `deidentifyFhirJson` now records a blocked row at its locus (`Observation._code`), with no value. `FhirDeidOptions` and `FhirExtractOptions` gain `parseIssues`: a caller of `deidentifyFhir` or `extractFhirLoci` who passes the issues `parseResource` returned gets the same rows, and without it nothing changes.
  - **Transform labels.** With `transformLabels` on, an element R4 requires that the pass removed for its format (`Encounter.status`) carries the Data Absent Reason in its place.
  - **What stays the same.** A value that fits its type is kept exactly as before, and none of the committed FHIR fixtures changes. An empty value is left as it was. At a `date`, a `dateTime` or an `instant`, a calendar date the date rule reads is still decided by that rule, even at a precision R4 does not give the type (a day where an `instant` belongs). The format check stops only what a format rules out: a name that fits a `code`, an `id` or a `uri` (`Coding.code` of `Smith`) is still kept and counted in `unexaminedResiduals`, and the limitations page says what a caller can do about it. So is a `SampledData.data` made of numbers (`123 45 6789`), which fits R4's words for the element.
  - **A `base64Binary` that fits its format passes this check unread.** Valid base64 at an `Attachment.data`, `Binary.data`, `Signature.data` or any other `base64Binary` fits its format, and this check does not decode it. It can hold a whole clinical note, a scanned form or an image with every identifier in it; the embedded-content entry of this release removes it by default.
  - **What a caller changes.** Nothing is required. To get rows for dropped `_`-siblings from `deidentifyFhir`, pass `parseIssues`.

- 108deb4: Input that a format's parser refuses now throws this package's own error, which carries no bytes of the input, in place of the parser's error, which could carry a patient's name.

  That error is a `DeidError` carrying the new fatal code `DEID_INPUT_UNPARSEABLE`.

  Before, `deidentifyDicomBuffer` let `@cosyte/dicom`'s `DicomParseError` through, and its `snippet` held 16 raw bytes of the file, so a caller who logged the error could log a patient's name. `deidentifyHl7String` and `deidentifyX12String` did the same with a `snippet` holding the first characters of the input, and `deidentifyTelecomString`, `deidentifyFhirJson` and `deidentifyCcda` let their parser's own error class through. `deidentifyCcda` re-reads the document's source XML and then its own output under `@cosyte/ccda`'s default limits, and either read can fail: a document parsed with looser `limits` can fail the first; a document parsed with the default limits that lies near the byte cap can fail the first too, because the document's `toString()` re-serializes it and escaping can make the text longer; and it can fail the second, because a keyed surrogate (64 characters) can grow the output past the cap. Now each throws a `DeidError` with a fixed message and no `cause`. Its new `parserCode` field holds the parser's code (such as `NOT_DICOM_PART_10` or `NO_MSH_SEGMENT`) when that code is one the parser publishes, and from `deidentifyDicomBuffer` its new `byteOffset` field holds where in your buffer the parser stopped, when the parser counted it from the start of the buffer.

  When `@cosyte/dicom`'s Annex E pass refuses, `deidentifyDicom` and `deidentifyDicomBuffer` now throw a `DeidError` too: `DEID_FORMAT_UNSUPPORTED` for an object under a JPIP Referenced Transfer Syntax, and `DEID_POLICY_INVALID` for a `uidRoot` the pass cannot use, in place of its `DeidentifyError`.

  `deidentifyCcda` now refuses its own output with `DEID_OUTPUT_INVALID` when `@cosyte/ccda` will not read it back, in place of a raw `CcdaParseError`, and throws `EMPTY_INPUT` in place of the bare `Error` or `TypeError` it threw for a `CcdaDocument` built by hand rather than by `parseCcda` (it retains no source XML) and for `null` or `undefined`. Any other value is read through its own `toString()`: a plain object or any text that is not well-formed C-CDA XML is refused with `DEID_INPUT_UNPARSEABLE`, and a string is read as C-CDA XML, as it was before this release.

  What a caller must change: a handler that caught `DicomParseError`, `DeidentifyError`, `Hl7ParseError`, `X12ParseError`, `NcpdpTelecomParseError` or `FhirCodecError` from one of these functions now catches `DeidError` and branches on `err.code` (`DEID_INPUT_UNPARSEABLE`, `DEID_FORMAT_UNSUPPORTED` or `DEID_POLICY_INVALID`). From `deidentifyCcda`, a handler that caught `CcdaParseError` now catches `DeidError` with `DEID_INPUT_UNPARSEABLE` (the source XML failed the re-read) or `DEID_OUTPUT_INVALID` (the de-identified output failed it), and one that caught the `Error` thrown for a hand-built document now catches `DeidError` with `EMPTY_INPUT`. In each case read `err.parserCode` where it branched on the parser's code. Code that read `err.snippet` gets nothing in its place: call the parser yourself on the same input to see its diagnostic, and treat that snippet as patient data.

## 0.2.13

### Patch Changes

- 5f03596: The FHIR adapter now replaces every element id, so free text a sender put in an element's `id` no longer reaches the output.

  - **What changed, on purpose.** This changes the default output for every input that carries an element id. Before, the `id` of an element (`Observation.code.id`, a `Coding`, a backbone, a `Bundle.entry`, an extension at any depth) and a primitive's `_`-sibling `id` (`Observation._status.id`, the `_state.id` of a part a reduced `Address` keeps) were passed through unchanged and only counted in `unexaminedResiduals`, under every profile. Now each is replaced the way a resource's logical id is, in the same table: the same id gets the same replacement throughout one call, a per-call sequence number under Safe Harbor and a keyed surrogate (flagged as a re-identification code) under a policy that pseudonymizes or hashes the medical record number category. A policy with any other transform for that category removes every element id. Each replacement has a manifest row at its locus, with no value. An element id that is an object or a list is removed and recorded. The `actionId` of a `relatedAction` in a `RequestGroup` or a `PlanDefinition` names an action's element id, so it is replaced by the same value and the link still resolves. With transform labels on, a resource whose element ids were replaced is labeled.
  - **Why replaced rather than removed.** R4 gives an element id no meaning outside the document, so removal would be as safe. Replacing it keeps the `relatedAction` links working and keeps the output's structure the same as the input's.
  - **What a caller sees change.** The output carries a replacement where it carried an element id, the manifest has one more row per element id, and `unexaminedResiduals` no longer names an element id. A reference to an element id written anywhere but an `actionId` (a `contentReference`, a `TestScript` fixture id) no longer resolves. The public type `FhirEditKind` gains a member, `primitive-id`: code that switches over every member of it must handle the new one. No call needs editing.

- 31bd1a5: The FHIR adapter now blocks every key inside an extension other than its url, id and nested extensions, so free text under a key such as `note` is removed rather than passed through.

  - **What changed, on purpose.** This changes the default output for an input that carries such a key. Before, a key R4 does not define on an extension (a `note` or `comment` beside the `url`, any name) was passed through unchanged and only counted in `unexaminedResiduals`, under every profile and with every option at its default. Now it is removed and recorded in the manifest as a block at its own locus (`Observation.extension[0].note`), with no value, exactly as an extension's `value[x]` is: in an `extension` and a `modifierExtension`, at any depth, on every resource. A `url` or an `id` on an extension that is not a string (a number, a boolean, an object, a list) is removed the same way. An extension on the `_`-sibling of the `state` or `country` a reduced `Address` keeps was passed through whole; its `value[x]` and unknown keys are now removed and recorded too, and its `url` and `id` stay. A `state` or `country` a reduced `Address` keeps that is not a string (an object, a list, a number, a boolean) was passed through whole on a person resource; it is now removed and recorded at its own locus (`Patient.address.state`), and a swept `Address` carrying one is removed whole, as one carrying an object there already was. With `keepPatientAnimal` on, a kept animal `Coding` whose `userSelected` is not a boolean (a string or a number) has that `userSelected` removed and recorded, and an unknown key on the `patient-animal` extension or one of its parts is removed. A primitive's `_`-sibling that arrived as something other than an object (a string, a number, a boolean or a `null`, as in `"_status": "..."` or an extension's `"_url": "..."`, or a list in the slot of a repeating primitive) was written back unchanged and not counted, on every resource and at every depth, the kept `state` and `country` of an `Address` and the `patient-animal` extension included. Now every primitive the pass writes is built from its value, its element `id` and the extensions the pass kept, so that text is removed and recorded as a block at the `_`-sibling's own locus (`Observation._status`), with no value. A `null` written as a primitive's value where FHIR JSON defines none (`"status": null`) is no longer written back either.
  - **What a caller sees change.** For an input with such a key, part or `_`-sibling, the output no longer carries it, the manifest has one more blocked row per key, part or `_`-sibling, and `unexaminedResiduals` has one fewer position per value the key or part held. An input without one gives the same output, manifest and residuals as before. An unknown key outside an extension is unchanged: removed on a person resource's own top level, passed through and counted elsewhere. An element `id` that is a string is unchanged too: passed through and counted. Nothing in the API changed, so no call needs editing.

- 60f6570: The FHIR adapter can keep an animal patient's coded species, breed and gender status, with the new `keepPatientAnimal` option, off by default.

  - **What changed.** `FhirDeidOptions` and the new `FhirExtractOptions` (the second argument `extractFhirLoci` now takes) gain `keepPatientAnimal`. With it on, a `Patient`'s first extension whose `url` is exactly `http://hl7.org/fhir/StructureDefinition/patient-animal` keeps the `valueCodeableConcept` of its first `species`, `breed` and `genderStatus` sub-extension, as codes: each `Coding`'s `system`, `version`, `code`, `userSelected` and, beside a code or system, `display`. A kept code gets no manifest row and is counted in `unexaminedResiduals`. Everything else stays blocked: a look-alike URL, any other sub-extension or repeat, any other `value[x]` such as a `valueString`, the concept's free `text`, and every other extension. `FHIR_PATIENT_ANIMAL_URL` exports the URL.
  - **What a caller changes.** Nothing. Without the option, the output, the manifest and the unexamined residuals are the same as before, byte for byte. To keep the animal fields, pass `keepPatientAnimal: true`, and only when the codes come from a terminology you trust: a kept code is not read, so a code that is really a name passes through.

- 074c729: The FHIR adapter now blocks a key FHIR R4 does not define, or a value of a shape it does not define, wherever it sits, so text a sender put there is removed rather than passed through.

  - **What changed, on purpose.** This changes the default output for an input that carries such a key. Before, a key R4 does not define outside an extension (`Observation.zzNote`, `Observation.code.coding[0].zzNote`, a key in a backbone, an `Identifier`, `meta`, a contained resource or a `Bundle` entry, below a person resource's top level) was passed through unchanged and only counted in `unexaminedResiduals`, under every profile and with every option at its default. Now it is removed whole, whatever it holds, and recorded in the manifest as a block at its own position, with no value, at any depth of any resource or datatype. The element names come from the R4 (4.0.1) definitions of every resource and datatype. A key inside a reduced `Address` that the `Address` datatype does not define was removed by the reduction without a row; it now has one. No option keeps such a key.
  - **The row names the key's position, never the key.** A key R4 does not define is text the sender chose, so a name or an identifier spelled as a key must not reach the manifest either. Its row writes `<withheld>` and the key's position among its parent's keys in place of the key: `{"resourceType":"Observation","status":"final","zzNote":"..."}` gives the row `Observation.<withheld>[2]`, and a key in the third place of a `Coding` gives `Observation.code.coding[0].<withheld>[2]`. That holds inside an extension too (`Observation.extension[0].<withheld>[1]` where a row used to read `Observation.extension[0].note`), on a kept animal code and in a reduced `Address`. A row at a key R4 does define keeps its name (`Observation.valueString`). A caller who matched a row by the unknown key's name matches it by its position now.
  - **Values of a shape R4 does not define.** A value whose JSON type is not the one R4 defines at its position is removed whole the same way, with a blocked row at its own locus and no value: a primitive of another JSON type than R4 gives it, which is a number or a boolean where R4 puts a string (`"valueString": 987654321`, `"code": {"text": 42}`, an element `id` held as a number, which used to be replaced) and a string or a boolean where R4 puts a number, or a string or a number where it puts a boolean (`"valueBoolean": "yes"`, `"total": "3"`, `"value": "5"` in a `Quantity`), at every depth and in every choice element; a string, a number, a boolean or a `null` where a structure belongs (`"subject": "..."`, `"generalPractitioner": ["..."]`, `"contained": ["..."]`, a `Bundle` entry's `"resource": "..."`), a structure where a primitive belongs (`"status": { ... }`, a `HumanName` where R4 puts a string), a list where R4 puts one value, one value where R4 puts a list (`"identifier": { ... }`, `"note": { ... }`), and a `null` that pads no repeating primitive. The JSON type of each primitive comes from the same R4 definitions: a `boolean` is a JSON boolean, an `integer`, a `decimal`, a `positiveInt` and an `unsignedInt` a JSON number, and every other primitive a JSON string. Before, such a value was passed through and counted, passed through with no row at all (a number at `valueString`, a string at `valueBoolean`), or read item by item by the rule for its element. A caller who sent a single object where R4 puts a list, or a number as a string, loses it now.
  - **Resources of a type R4 does not define.** A resource whose `resourceType` is missing or is not one R4 defines (an unknown name, the abstract `Resource` or `DomainResource`, a datatype's name) is removed whole, wherever it sits, with one blocked row at its locus and no value. Before, its type and the fields no rule reads (`implicitRules`, `language` and `meta.source` among them) reached the output. At the root the output is now `{}` and the row's locus is `<withheld>`, so the type the sender wrote reaches neither the output nor the manifest.
  - **Rows for dropped primitive extensions.** An extension on a primitive's `_`-sibling (`_birthDate.extension`, `_code.extension`) is not written to the output, bar the ones on the `state` or `country` a reduced `Address` keeps. It used to leave no manifest row; now each one gets a blocked row at its own locus (`Patient._birthDate.extension[0]`), with no value. Beside a primitive the pass removes, the primitive's own row still covers it.
  - **What a caller sees change.** For an input with such a key, value or resource, the output no longer carries it, the manifest has one more blocked row for each (one that names the position, not the key, for a key R4 does not define) (or one blocked row in place of the rows a rule wrote inside it), and `unexaminedResiduals` no longer names the positions under it. For an input with a primitive extension the output does not carry, the manifest has one more blocked row per extension. A conformant input with no primitive extension the output drops gives the same output, manifest and residuals as before. Nothing in the API changed, so no call needs editing.

## 0.2.12

### Patch Changes

- 8ce91bb: The C-CDA adapter allocates less memory for each document it reads, and its output is unchanged.

  - **What changed.** Locating PHI walks the document's tree up to three times, and each walk composed every element's path segments afresh, with two new maps for every element, leaves included. The segments of each element's children are now composed once per call and kept for the other walks, and an element with fewer than two children builds no map. The tree the pass edits is also dropped before the output is parsed, so it can be collected during that second parse.
  - **What a caller changes.** Nothing. The transformed document, the manifest and the unexamined residuals are the same as before, position for position.

- 43fae9a: The DICOM adapter now removes an animal patient's Breed Registration Sequence and Breed Registration Number, which PS3.15 Table E.1-1 does not list.

  - **What changed in output.** Before, Breed Registration Sequence `(0010,2294)` and Breed Registration Number `(0010,2295)` left the pass unchanged and were only counted as unexamined residuals, because the delegated Annex E pass keeps what Table E.1-1 does not name. A registration number names one animal, and its registry holds the owner's name and address. Now both are removed at the top level, each removal gets a manifest row (`removed`, category (R)), a number inside the sequence gets its own row, and the result carries a `DICOM_BREED_REGISTRATION_REMOVED` warning naming the removal as going beyond Table E.1-1.
  - **New refusal.** A file that carries either attribute inside a sequence the pass keeps is refused with `DEID_FORMAT_UNSUPPORTED`, as a cleaned coded list nested in a kept sequence already is.
  - **New export.** `BREED_REGISTRATION_REMOVED_CODE` from `@cosyte/deid/dicom`.
  - **What a caller changes.** Nothing for a file with no breed registration. A reader that expected the registration in the output now finds it gone, and a check on the warnings or the manifest sees the new entries.
  - **Documented.** Known limitations gains an "Animal patients" section: what the HL7 v2 and DICOM adapters do with each field only an animal record has.

- 8678793: The NCPDP Telecom adapter now generalizes the Claim segment's Date Prescription Written and Associated Prescription/Service Date to the year, as it does the Date of Service.

  - **What changed in output.** Before, the Claim segment (`07`) was retained whole, so `414-DE` Date Prescription Written and `457-EP` Associated Prescription/Service Date left the pass unchanged and were only counted as unexamined residuals. Now each is a date locus in the Safe Harbor dates category: `20250602` becomes `2025` under Safe Harbor, it is shifted under a profile that shifts dates, and the manifest carries a row for `07/DE` and `07/EP`. They no longer appear in `unexaminedResiduals`. Every other Claim field, and every Pricing field, is kept as before.
  - **New export.** `TELECOM_RETAINED_SEGMENT_RULES` from `@cosyte/deid/ncpdp` names the fields a rule reaches inside a retained segment: these two Claim dates.
  - **What a caller changes.** Nothing to call differently. A reader that expected the full date in `414-DE` or `457-EP` now gets the year, and a check on the manifest or the residual list sees the two new rows in place of two residuals.

- 4634c04: The NCPDP Telecom adapter now removes every Prior Authorization field but its type code, and generalizes the response DUR segment's Previous Date Of Fill to the year.

  - **What changed in output.** Before, the Prior Authorization segment (`12`) was retained whole, so a representative's name and address, the request dates and the authorization number submitted (`462-EV`) left the pass unchanged and were only counted as unexamined residuals. Now the segment is mapped: the type code (`461-EU`) is kept when it has the form of a code, and every other populated field is removed and gets a manifest row (`12/EV`, `12/PE` and so on). In a response, the DUR / PPS segment's Previous Date Of Fill (`530-FU`) is now a date locus in the Safe Harbor dates category: `20250511` becomes `2025` under Safe Harbor, it is shifted under a profile that shifts dates, and the manifest carries a `24/FU` row. Neither appears in `unexaminedResiduals` any more.
  - **New export.** `TELECOM_RETAIN_SEGMENT_REASONS` from `@cosyte/deid/ncpdp` gives the reason each kept segment is kept, and `TELECOM_RETAIN_SEGMENTS` is now read off it. `TELECOM_RETAINED_SEGMENT_RULES` gains the `24` entry; `TELECOM_LOCUS_MAP` and `TELECOM_SEGMENT_RETAIN_FIELDS` gain a `12` entry.
  - **What a caller changes.** A check that `TELECOM_RETAIN_SEGMENTS` has `"12"` now reads false. A reader that expected Prior Authorization values or the full previous date of fill now finds them removed or cut to the year, and a check on the manifest or the residual list sees the new rows in place of the residuals.

- 8b1a760: The NCPDP Telecom adapter now removes the Claim segment's Scheduled Prescription ID Number and Alternate ID, and generalizes the Clinical segment's Measurement Date to the year.

  - **What changed in output.** Before, `454-EK` Scheduled Prescription ID Number and `330-CW` Alternate ID in the Claim segment (`07`), and `494-ZE` Measurement Date in the Clinical segment (`13`), left the pass unchanged and were only counted as unexamined residuals. Public Medicaid payer sheets name and place all three. Now `454-EK` and `330-CW` are removed under every profile, with a manifest row each (`07/EK`, `07/CW`): no public sheet gives their length or picture, so no surrogate is kept even under a profile that keeps other identifiers as keyed surrogates. Every `494-ZE` is a date locus in the Safe Harbor dates category: `20250301` becomes `2025` under Safe Harbor, it is shifted under a profile that shifts dates, and the manifest carries a `13/ZE` row. None of the three appears in `unexaminedResiduals` any more.
  - **Changed export.** `TELECOM_RETAINED_SEGMENT_RULES` from `@cosyte/deid/ncpdp` gains `EK` and `CW` (mode `block`) in its `07` entry and a new `13` entry with `ZE` (mode `date`).
  - **What a caller changes.** A step that removed these fields after the pass can stay or go: they are gone or cut to the year already. A check on the manifest or the residual list sees the new rows in place of the residuals, and a reader that expected the full measurement date now gets the year or a shifted date.
  - **Sources.** The NCPDP guide lists the public payer sheets read for each field and the date they were read.

## 0.2.11

### Patch Changes

- 00d435b: The DICOM adapter now takes three PS3.15 Annex E options a caller can name: Clean Descriptors, Retain Patient Characteristics and Retain Device Identity.

  - **What changed.** `deidentifyDicom` and `deidentifyDicomBuffer` take a new `annexEOptions` list. Each option named is applied by `@cosyte/dicom`, written to De-identification Method Code Sequence `(0012,0064)` by its CID 7050 term (`113105`, `113108`, `113109`), named in De-identification Method `(0012,0063)`, listed on `retained`, and marked `applied` in `optionDeclarations`. Every attribute a Retain option kept is now a `retained` manifest row with `DEID_RESIDUAL_RETAINED`. `DICOM_ANNEX_E_OPTIONS` and the `DicomAnnexEOption` type are exported from `@cosyte/deid/dicom`.
  - **Clean Descriptors and coded lists.** `@cosyte/dicom` cleans a sequence in the option's column (the diagnosis code sequences, Reason for Visit, Request Attributes, Reason for Requested Procedure, Prescription Notes) by keeping its items, free-text Code Meaning included. So the adapter removes each such sequence at the top level of the dataset and records it `removed`; one nested inside a sequence the pass keeps refuses the run with `DEID_FORMAT_UNSUPPORTED`.
  - **Fail closed.** Each option keeps something Safe Harbor removes: coded list items, an age over 89, device identifiers with the device's dates and locations. So a run under a policy named `safe-harbor`, the default included, that names any of them throws `DEID_POLICY_INVALID` before anything is de-identified. Any other option name, an option named twice, or a value that is not a list of names is refused with the same code rather than ignored. Pixel cleaning stays out: the two pixel options are always declared withheld.
  - **Patient's Age is filed under dates.** A manifest row for Patient's Age `(0010,1010)` now carries category `DATES`, as an age does in every other adapter, where it carried `OTHER_UNIQUE_ID`. That includes the row the Basic Profile writes when it removes the age.
  - **What a caller changes.** Nothing, unless you want an option or read the category of the Patient's Age row: with `annexEOptions` absent or empty, the output bytes are what they were. To use an option, pass a policy with a name other than `safe-harbor`, for example `defineDeidPolicy({ name: "imaging-research" })`, and name the option.

- ff7bbb7: The DICOM adapter now refuses a dataset holding an element copied by object spread with its own typed error, instead of failing with a bare TypeError from inside the parser.

  - **What changed.** From `@cosyte/dicom` 0.1.12 on, an element's `rawBytes` is read through an accessor, so a copy made with `{ ...element }` keeps the tag, the VR and the length but carries no value bytes. Handed such a copy, `deidentifyDicom` used to fail with `TypeError: Cannot read properties of undefined` from inside `@cosyte/dicom`, or, for an attribute the profile removes, act on it without reading it. It now throws a `DeidError` with the code `DEID_POSITIONS_UNENUMERABLE` before anything is delegated, naming where the element sits (its sequence path and its tag) and never its value. A sequence item holding such a copy is refused the same way.
  - **What a caller changes.** Copy an element through the `Element` constructor from `@cosyte/dicom`, passing `rawBytes: element.rawBytes` with its other fields, rather than with object spread. A dataset `parseDicom` returns, and one built from such elements, de-identifies exactly as before.
  - **Supported Node versions.** Unchanged: Node 22 and later. Our CI now runs the test suite on Linux, Windows and macOS on Node 22, 24 and 26, and under Bun.

- 7023434: The type declarations' comments now describe output in the package's own words, and the FHIR adapter's overview says free text is blocked, as the code does. No behavior changes.

  - **FHIR free text.** The `@cosyte/deid/fhir` overview said an `Observation.valueString` and an `Annotation.text` are retained. They are not: a `note`, a `contentString` and an uncoded `valueString` are blocked and recorded as `DEID_FREETEXT_BLOCKED` unless a redactor you supply returns its own text, and the narrative `text.div` is blocked at any depth. The comment now says so. What a pass removes, keeps or records is unchanged.
  - **Wording.** The `@example` comments on the HL7 v2, C-CDA, FHIR, X12 and NCPDP results and appliers called their output "de-identified". They now call it transformed, the label the package gives its output (`OUTPUT_LABEL`). The README's samples and status (the 0.2 line) follow.
  - Nothing a caller writes needs to change.

- 465f62e: The FHIR adapter can now mark its output as transformed: an opt-in `meta.security` label on each resource it changed, and a Data Absent Reason where it removed a required element.

  - **What changed.** `deidentifyFhir` and `deidentifyFhirJson` take a new `transformLabels` option (the new `FhirDeidOptions` type, which extends `DeidOptions`), and `applyFhir` takes it as a fourth argument (`FhirApplyOptions`). With it on, each resource the pass changed gets the `meta.security` coding `REDACTED` from `http://terminology.hl7.org/CodeSystem/v3-ObservationValue`, added to any labels already there, and an element R4 requires that the pass removed or emptied gets the `data-absent-reason` extension with the code `masked` in its place. A contained resource is never labeled; its container is. `FHIR_TRANSFORMED_SECURITY_LABEL` and `FHIR_DATA_ABSENT_REASON` export the two codes.
  - **What the label claims.** `REDACTED` says some of the resource was filtered out. It does not say the resource is de-identified, anonymized or pseudonymized.
  - **What a caller changes.** Nothing: the option is off by default, and without it the output is what it was. To use it, pass `{ transformLabels: true }`.

- 4154d71: The six parser peer ranges now start at the lowest release our CI runs the whole test suite on, instead of admitting every 0.1 release.

  - **Narrowed peer ranges.** `@cosyte/hl7` moves from `^0.1.0` to `^0.1.8`, `@cosyte/ccda` to `^0.1.6`, `@cosyte/fhir` to `^0.1.8`, `@cosyte/x12` to `^0.1.10`, `@cosyte/ncpdp` to `^0.1.6` and `@cosyte/dicom` to `^0.1.11`. Each is still optional, and each still admits every later 0.1 release. The NCPDP floor is the release whose decode the transaction count refusal reads.
  - **Upgrading from an older parser.** A project that pins a parser below its new floor gets a peer conflict from npm (ERESOLVE) or a peer warning from pnpm and yarn when it installs this version. Move that parser to a release in its range, for example `npm install @cosyte/hl7@^0.1.8`; no code change is needed. Narrowing a range can stop an install that resolved before, which we release as a patch while the package is below 1.0.
  - **Both ends tested.** A new workflow installs all six parsers at the lowest release each range admits, then at the highest published one, and runs the whole suite on each: the lowest on every pull request, both on every change to main and nightly.
  - **Tested parser releases.** The tests and benchmarks now run on `@cosyte/hl7` 0.1.12, `@cosyte/ccda` 0.1.11, `@cosyte/fhir` 0.1.13, `@cosyte/x12` 0.1.13, `@cosyte/ncpdp` 0.1.7 and `@cosyte/dicom` 0.1.13. The output-equivalence digests are unchanged on these releases, so no de-identified output, manifest row or unexamined residual moves.

- c015210: The restricted three-digit ZIP list now follows the 2020 Census, so six more prefixes become `000` under Safe Harbor.

  - **Six prefixes added.** `202`, `204`, `205`, `369`, `753` and `772` each held 20,000 people or fewer in the 2020 Census (table P1 of the Demographic and Housing Characteristics File, by five-digit ZCTA, summed by the first three digits). A ZIP starting with one of them is now generalized to `000` where it kept its three digits before, and its manifest row is `DEID_CATEGORY_GENERALIZED` instead of `DEID_RESIDUAL_RETAINED`.
  - **None removed.** The 17 prefixes the HHS guidance lists from the 2000 Census all stay, including the five (`063`, `790`, `830`, `831`, `890`) that are over 20,000 in 2020, so no ZIP that became `000` before keeps its prefix now. `RESTRICTED_ZIP3` holds 23 prefixes.
  - **`RESTRICTED_ZIP3_SOURCE`.** `census` is now `"2020"` (it was `"2000"`), a new `dataset` field names the Census table, and `citation` names the regulation and the HHS guidance whose list is kept. A caller that compared `census` to `"2000"` must compare to `"2020"`.
  - **What a caller sees.** Output changes only for a ZIP in one of the six added prefixes. The limitations page says where the list comes from and how it is rebuilt from a newer census.

## 0.2.10

### Patch Changes

- 7430cd4: Keyed X12 surrogates now fit their elements, a C-CDA root the header replaced is replaced on every element carrying it, and X12 files before 00402 keep values holding a `U`.

  - **Keyed X12 surrogates fit their fields.** Under a preset that pseudonymizes or hashes, an X12 surrogate used to be the whole 64-character digest, longer than `REF-02`, `TRN-02` and `SBR-03` (50 characters in 005010, 30 in 004010), `CLM-01` and `CLP-01` (38) and the name elements allow. It is now the digest cut to the element's maximum, read for the functional group's version: the 005010 maxima when `GS-08` names 005010 or later, the 004010 maxima otherwise. Each character kept is 4 bits, so `REF-02` keeps 200 bits in 005010 and `CLM-01` 152. For a billion distinct values under one key, the chance that any two share a cut surrogate is at most 3.9e-13 at the shortest length kept, 25 characters (100 bits: a name with a middle name, or a first name in 004010). The same value under the same key still gets the same surrogate in fields of one length, and its first characters in a shorter one, and a holder of the output still cannot compute it without the key. A position shorter than 20 characters (80 bits) gets no surrogate: a name with a prefix or a suffix, a postal code and every date are removed and recorded as `DEID_LOCUS_BLOCKED` instead. Free text a caller's redactor writes into `MSG-01`, `III-04`, `K3-01` or `NTE-02` is blocked when it is longer than the element.
  - **`GenericLocus.maxLength`.** A new optional field: the most characters a position holds. The engine cuts a keyed surrogate to it (or blocks the value when it is under 20), writes a stand-in that does not fit in its shape as its bare sequence number, and blocks any other value it writes that does not fit. Only the X12 adapter sets it; a caller that does not set it sees no change.
  - **C-CDA roots the header replaced.** A root the header replaced, because an `<id>` there carried it with no extension, is now replaced on every element that carries it as its `@root`, with an extension or without: another header `<id>`, the document's own `<id>` and `<setId>`, and a clinical body `<id>`. It takes the same replacement, recorded at the root's own position (`.../id@root`), and the extension beside it is decided as before. `CcdaEditKind` gains `"id-root"`.
  - **The X12 repetition separator is read by version.** Before 00402, `ISA-11` is the standards identifier `U`, not a separator, so a value holding a `U` (a reference such as `BHT-03`, a service type code such as `UC`) is no longer removed. Where `ISA-12` cannot be read as a version, or `ISA-11` is a punctuation character, `ISA-11` is still read as the separator.

  Outputs that move: an X12 interchange de-identified under a preset that pseudonymizes or hashes (the limited data set preset among them) whose keyed values sit in elements shorter than 64 characters, which now carry shorter surrogates or none; a C-CDA document whose header replaces a root that another element carries beside an extension; and an X12 interchange before 00402 with a `U` in a value its position keeps. A caller that stored 64-character X12 surrogates from an earlier release matches them to new output on the cut length. The limitations page names what this does not cover: the other adapters set no bound, so a keyed surrogate there is still written whole.

## 0.2.9

### Patch Changes

- 8106052: X12 trace numbers and C-CDA ids with no extension are now replaced, and FHIR languages and NCPDP other payer fields are kept only in a strict format.

  - **X12 trace numbers.** `TRN-02` is now replaced rather than kept: under the Safe Harbor default by a sequence number counted from 1 in the order the distinct trace numbers are met in one call, recorded as `DEID_IDENTIFIER_SUBSTITUTED`; under a keyed policy by the keyed surrogate. The same trace number gets the same replacement throughout the call, so a response's echo of a request's trace in the same interchange still matches. A request and its response de-identified in separate calls no longer match; a caller who reconciles them across calls needs a keyed policy, which does not claim Safe Harbor. A `TRN` with no `TRN-01` loses every value after it, as any segment missing its first required element does.
  - **X12 single values.** A position kept as a bounded run of printable text (`TRN-03`, `TRN-04`, `BHT-03`, `CLP-07`, and the `ISA` and `GS` sender and receiver ids among them) is kept only as one value: a value holding the component or the repetition separator is removed and recorded as blocked.
  - **X12 party numbers.** An 820 `ENT` now starts a new section, so a payee before it no longer vouches for a party-number `REF` after it. A provider `NM1` or `N1` that carries neither a name nor an identifier no longer vouches for one either, which matches the manifest: such a party has no `DEID_PARTY_ROLE_RETAINED` row.
  - **C-CDA ids with no extension.** An `<id>` with no extension, or an empty one, is identified by its root, so the root is now replaced: in every header participation (it was removed before) and in the document's own `<id>` and `<setId>` (they were kept and counted before). Under the Safe Harbor default the replacement is a stand-in in the root's shape (an OID under `2.25`, a UUID, or a plain token), recorded as `DEID_IDENTIFIER_SUBSTITUTED`; under a keyed policy it is the keyed surrogate. Either is the same for the same root throughout the document, so a `setId` that repeats the `id` still repeats it. A clinical body `<id>` with a root the header replaced gets the same stand-in; any other body `<id>` is kept and counted as before. A caller that read an empty `root` as the sign of a removed id now finds a stand-in there.
  - **FHIR `language`.** A person resource keeps `language` only as a language tag in canonical form whose primary subtag is one of the 184 two-letter ISO 639-1 codes, optionally followed by a four-letter script and a region (`en-US`, `es-419`, `zh-Hant-TW`). A short name such as `Smith` or `Mary-Ann`, a three-letter primary subtag, a variant, extension or private-use part, and other casing are removed and recorded as blocked.
  - **NCPDP Telecom other payer fields.** The other payer id (`340-7C`) is kept only as five or six digits (a BIN or an NAIC company code); any other value is removed and recorded as blocked. The other payer processor control number (`MH`) is no longer in `TELECOM_SEGMENT_RETAIN_FIELDS["05"]` and is removed and recorded whatever it holds.

  Outputs that move: a C-CDA document with an extension-less `<id>`, any X12 interchange with a `TRN`, and an NCPDP request whose other payer id is not five or six digits or that carries `MH`. The limitations page now lists which identifiers survive a pass and why, and the FHIR guide says that removing the conditional headers of a transaction Bundle can create duplicates on a server.

## 0.2.8

### Patch Changes

- add8545: Values in shapes a rule did not expect are now removed from HL7 v2 identifiers and dates, NCPDP Telecom kept fields, FHIR person resources and FHIR conditional request headers.

  A generated leak property now runs for each of the six adapters: it writes tagged synthetic values at generated positions and in generated shapes, and each must be removed or counted on `unexaminedResiduals` at its own position. What it found, each now fixed:

  - **HL7 v2 identifiers.** An identifier the map names (PID-2/3/4/18/21, NK1-12/33, GT1-2/19/29, IN1-8/10/36/49, IN2-6/7/61, and PV1-19 when it is transformed) now keeps its number as the policy transforms it, its assigning authority (CX.4), and its type code (CX.5) only when HL7 Table 0203 (v2.5.1) defines that code. Every other component is removed: the check digit and its scheme, the assigning facility, the effective and expiration dates, the jurisdiction and the agency. Before, every component after the number was kept as it arrived. A repetition with no number that holds anything else is now blocked and recorded (`DEID_LOCUS_BLOCKED`) rather than kept whole. The assigning authority is now counted as an unexamined residual at its own component.
  - **HL7 v2 dates.** A date the pass reduces is now written back alone: a component after it in the same repetition (a degree of precision, or anything else) is removed. A date position whose date is empty but which holds a value in a later component or subcomponent is blocked and recorded.
  - **NCPDP Telecom.** A field a Patient, Prescriber, Insurance or Coordination of Benefits segment keeps (gender, state, the qualifiers, person code, counts, amounts, the other payer id) is kept only in its own format; a value in any other shape is blocked like an unlisted field.
  - **X12 party numbers.** A `REF` that names a party's own number (`0B` state license, `TJ` tax id, `EI`, `HPI`, `1A` to `1D`, `1G`, `1J`, `G2`, `N5`, `N7`, `D3`, `EW`, `X4`, `LU`, and the payer, payee, submitter, receiver and claim office numbers `2U`, `PQ`, `EO`, `EV`, `FY`) is now kept only when the last `NM1` / `N1` party before it in its section is one its role keeps, such as a provider. A section starts at the transaction set, at every `HL`, and at every member `INS` of an 834. After the individual, a relative, an employer, an unknown party, or no party in its section, it is removed and recorded as blocked; before, the qualifier alone kept it. This removes the 835 header receiver id (`REF*EV`), which comes before any party.
  - **FHIR person resources.** A string at a person resource's top level is kept only when it is a `gender` in the R4 value set or a `language` shaped as a language tag. A string where R4 puts a structure (`link`, `contact`, `managingOrganization`, `patient`, `generalPractitioner`), a gender outside the value set, and an `implicitRules` URI are now removed and recorded.
  - **FHIR conditional request headers.** `Bundle.entry.request.ifNoneExist`, `ifMatch` and `ifNoneMatch` are now removed whatever they hold and recorded as blocked: a search string such as `identifier=system|value` or `_id=value` carries an identifier, and an entity tag carries a version id. A conditional create becomes an unconditional one.

  The property also finds values kept on purpose because they have the shape their position expects: an X12 trace number, an X12 procedure code under a qualifier with no published code shape, the name and identifier of an X12 party its role keeps, an X12 claim, authorization, referral or classification number (each ties to one person's visit, so a caller who needs them gone must remove them), and a C-CDA header code, display name and identifier root. These are unchanged, and the limitations page names each one.

  What a caller sees: HL7 v2 output bytes change only for an identifier or a date that carried those extra components (the output bytes of our committed fixtures are unchanged); the HL7 v2 residual inventory gains the assigning authority positions; a FHIR person resource loses an `implicitRules`, a `language` that is not a language tag, and any string at a structure position; a FHIR transaction entry loses its conditional headers. Nothing in the public API changes.

  FHIR resource id replacement, released in 0.2.7, has no opt-out: no option keeps resource ids. It costs about 7 percent on a single Patient: FHIR R4 text in and text out for one Patient of about 1 KiB went from 40.31 to 43.31 microseconds on the GitHub runner.

## 0.2.7

### Patch Changes

- fcb4138: FHIR resource ids, and the ids in fullUrls and references, are now replaced rather than passed through, with every reference still resolving inside the document.

  This changes output bytes for every FHIR document that carries a resource `id`, a `Bundle.entry.fullUrl`, a `Reference.reference`, a `Bundle.entry.request.url` or a `Bundle.entry.response.location`. Before, each passed through verbatim and was counted only as an unexamined position; a server's id for a `Patient` is often the medical record number itself. Now the id is replaced and recorded at its own position under the medical record number category, and the same id gets the same replacement throughout one call:

  - Under a policy that withholds that category (`redact` or `block`, the Safe Harbor default), the replacement is a stand-in: the id's sequence number among the distinct ids met in the call, counted from 1 in document order, never computed from the id. A UUID becomes `00000000-0000-4000-8000-` and the number in twelve hex digits, and an OID becomes `2.25.` and the number. The manifest records it with the new disposition code `DEID_IDENTIFIER_SUBSTITUTED`, not flagged as a re-identification code, and no key is needed.
  - Under `pseudonymize` or `hash` (the limited data set preset pseudonymizes), the replacement is the keyed surrogate: for an id that is neither a UUID nor an OID, exactly what `registry.pseudonym(id)` returns under `pseudonymize`; for a UUID or an OID, the first 128 bits of that digest as a version 8 UUID or as a decimal under `2.25`. The same key gives the same surrogate in every call, so a corpus links. Each is flagged `reidentificationCode`, as a pseudonym is.
  - Under any other transform the id is removed, with every literal that carries it.

  The structure around an id is kept: the `#` of a contained reference, the resource type, the `urn:uuid:` or `urn:oid:` scheme, and the server base of an absolute URL whose base is the base of a `fullUrl` in the same input. A `/_history/vid` suffix is dropped. `#` alone and a resource type alone in a request url are kept. Removed and recorded as blocked: a literal whose type is not an R4 resource type, a search or conditional url, a relative, absolute or `#` id outside the R4 `id` alphabet (a `urn:uuid:` or `urn:oid:` tail is replaced whatever it holds), any other scheme, an empty or non-string value, an absolute reference to a server no `fullUrl` in the input names (every absolute reference in a single resource included), and a resource `id` held as an object or a list.

  Not covered, and stated on the limitations page: the server base of a `fullUrl` is kept verbatim, and an id written in `meta.versionId`, `meta.source`, `Bundle.link.url`, an `Attachment.url`, any other uri, or an element's own `id` is still passed through and counted as unexamined.

  `GenericLocus` gains an optional `referencedId`, which a caller building loci by hand can set to get the same replacement; `FhirEditKind` gains `"reference"`; `DEID_DISPOSITION_CODES` gains `DEID_IDENTIFIER_SUBSTITUTED`. A caller with an exhaustive switch over `FhirEditKind` or `DeidDispositionCode` adds the new case. A caller that joined a de-identified FHIR document back to its source by resource id, or that read the residual inventory for `fullUrl`, `id` or `reference` positions, now reads the manifest rows at those positions instead.

## 0.2.6

### Patch Changes

- 4db541d: An age over 89 written as a number, and several birth dates and contact fields the maps missed, are now removed under the Safe Harbor policy.

  This changes output bytes for documents that carry these positions. Under a policy that generalizes dates, the default `safe-harbor` policy included, an age over 89 written as a number is removed and recorded as `DEID_CATEGORY_GENERALIZED` with the disposition `removed`; an age of 89 or under is kept exactly as written, recorded with the disposition `retained` and the code `DEID_RESIDUAL_RETAINED`. The unit is read first, so an age in months, weeks or days is converted to years, and an age with an unknown unit is blocked. The ages located are an HL7 v2 OBX result typed `NM` whose OBX-3 codes it as an age (LOINC `30525-0` and others), a FHIR `Age` (`Condition.onsetAge`, `FamilyMemberHistory.ageAge` and `deceasedAge`, and the other `Age` arms), each bound of an age `Range`, an age-coded `Observation.valueQuantity`, `valueInteger` or `valueRange`, and a C-CDA age observation in the clinical body. Under a date-shift policy every age is kept and recorded as a residual.

  Birth dates now treated as birth dates, so a year that shows an age over 89 is removed: HL7 v2 `NK1-16`, an OBX date result coded as a birth date (LOINC `21112-8`), a relative's `birthTime` in a C-CDA family history (and any other `birthTime` in the clinical body), FHIR `FamilyMemberHistory.bornDate`, each bound of `bornPeriod`, `bornString`, and an `Observation.valueDateTime` coded as a birth date.

  A removed C-CDA `birthTime`, and a removed C-CDA age, now carry `nullFlavor="MSK"` instead of being written empty. Other removed C-CDA dates are written as before.

  The HL7 v2 map now names `NK1-12` (employee number, blocked), `NK1-13` (organisation name, removed) and the v2.7 telecoms `PID-40`, `NK1-40` and `NK1-41` (removed). `NK1-33` and `NK1-37` were swapped in the map: `NK1-33` is now read as the associated party's identifiers (one identifier per repetition, recorded as a medical record number) and `NK1-37` as the contact person's Social Security number. Both were removed before and are removed now; the recorded category, and what a keyed policy does with each, change. FHIR now removes `Location.position` unless the Location is positively a fixed facility: a facility Location must carry a facility `type` code (v3 RoleCode by URI or OID, such as `HOSP`) to keep its position. A Location with no `type`, an ambulance or mobile unit, a `physicalType` of house or anything unknown, a mixed or unknown coding, or any `partOf` removes it; a physical type such as building or bed never keeps it on its own.

  `GenericLocus` gains an optional `ageUnit`. A caller who builds `age` loci by hand sets it to get the number rule; without it an age over 89 still becomes `90+`. `FhirEditKind` gains `"age"` and `CcdaEditKind` gains `"age-value"`: a caller with an exhaustive switch over either adds the new case.

## 0.2.5

### Patch Changes

- 8320104: A date of birth whose year shows an age over 89 is now removed under the Safe Harbor policy, rather than kept as a year.

  This changes output bytes for anyone who de-identifies records of people aged 90 or older under a policy that generalizes dates, the default `safe-harbor` policy included. Before, the year of the birth date was kept and recorded as a `DEID_RESIDUAL_RETAINED` residual. Now, when the year is 90 or more years before the UTC year of the call, the field is emptied and the manifest records `DEID_CATEGORY_GENERALIZED` with the disposition `removed`. This covers HL7 v2 `PID-7`, `GT1-8` and `IN1-18`, every C-CDA `<birthTime>`, FHIR `birthDate`, X12 `DMG-02` and NCPDP Telecom `304-C4`. A year-only FHIR `birthDate` is now located and recorded too. DICOM is unchanged: the Basic Profile already empties Patient's Birth Date for everyone.

  An age written as a value (an HL7 v2 numeric OBX result, a FHIR `Age` or `valueQuantity`, a C-CDA age observation) is still not located or aggregated by any adapter and passes through unchanged; the caller must handle it. Known limitations names this and three birth-date positions the rule does not reach.

  The age is measured against the year the pass runs, not a date in the document, and by year alone, so the same input can lose a birth year in a later calendar year. Birth years under the line, and every date that is not a date of birth, keep their year exactly as before. A date-shift or retention policy is unaffected.

  `GenericLocus` gains an optional `dateOfBirth` flag. A caller who builds loci by hand for the root entry sets `dateOfBirth: true` on a birth-date locus to get the rule; without it the year is kept as before. The HL7, NCPDP Telecom and X12 rule types gain the same optional field.

## 0.2.4

### Patch Changes

- 0056eee: The NCPDP Telecom adapter now refuses a transaction with a repeated Patient or Claim segment, and the HL7 v2 adapter a message with more than one MSH segment.

  A request that declares one transaction and carries a second patient's Patient and Claim segments with no Group Separator in front of them decodes as one transaction. It was de-identified, and the second patient's dates were shifted under the caller's one patient context, giving two people one date-shift offset. `deidentifyTelecom` and `deidentifyTelecomString` now refuse a transaction carrying more than one Patient (`01`) or Claim (`07`) segment with `DEID_FORMAT_UNSUPPORTED`, before anything is extracted. In the same way, HL7 v2 messages written one after another with no batch envelope parse as one message with a second `MSH`; `deidentifyHl7` and `deidentifyHl7String` now refuse that with `DEID_FORMAT_UNSUPPORTED`. A caller that sent either shape splits it and de-identifies each part with its own context; nothing else changes. X12 interchanges, which name several people by design, are handled as before, and the limitations page now says that one call shares one date-shift offset across everyone in it.

## 0.2.3

### Patch Changes

- e9636fe: The NCPDP Telecom adapter now refuses a transmission whose declared transaction count is above 1 or disagrees with what decoded.

  A Group Separator starts each Telecom transaction, and what precedes the first belongs to the transmission. Since `@cosyte/ncpdp` 0.1.6 reads it that way, a request that declares two transactions but leaves out the Group Separator in front of the first decodes as one transaction behind transmission-level segments, and the refusal, which counted decoded transactions only, let it through. `deidentifyTelecom` and `deidentifyTelecomString` now also refuse, with `DEID_FORMAT_UNSUPPORTED` and the same message, a transmission whose header declares more than one transaction or whose decode carries `NCPDP_TELECOM_TRANSACTION_COUNT_MISMATCH`.

  The model handed to `serializeTelecom` now carries the de-identified transmission-level segments on `transmissionSegments`, not the parsed ones, and the transaction keeps only its own segments. The serialized output is unchanged. The peer range for `@cosyte/ncpdp` stays `^0.1.0`.

## 0.2.2

### Patch Changes

- a10bc66: Added the npm keywords anonymization and redaction so the package is easier to find in npm search.
- 150704d: The HL7 v2, DICOM and X12 passes and the manifest now do less work per document, and every de-identified output, manifest row and unexamined residual is unchanged.

  - **HL7 v2.** The check that the transformed message round-trips through its parser now reads the message once and writes it back once, where it read it twice and wrote it three times. The result carries the wire it wrote on a new `hl7` field, the same text as `document.toString()`, so a caller that wants the text no longer writes the message again: read `result.hl7` instead of calling `result.document.toString()`. A new `deidentifyHl7String(raw, options)` parses one message and de-identifies it, like `deidentifyX12String` and `deidentifyFhirJson`. Nothing existing changed, and a message that does not round-trip is still refused with `DEID_OUTPUT_INVALID`. `hl7` is a required field of `Hl7DeidResult`, so code that builds its own `Hl7DeidResult` (a mock or a wrapper) must now set it, to the message's text.
  - **DICOM.** Pixel Data is copied at most once. `deidentifyDicomBuffer` writes its file with the Pixel Data value copied once, straight into the returned buffer, and `deidentifyDicom` no longer writes the Pixel Data at all to check the coded method declaration, which sits in front of it. The bytes returned are the same bytes as before.
  - **The manifest and the unexamined residuals.** A repeated row or position is counted in place, and a manifest row is found by its locus instead of a key built for every value, so the policy engine's time grows in line with the number of loci.
  - **X12.** The X12 pass records the elements it decided on each segment directly, instead of under a key built for each segment.

  The parsers the tests and benchmarks run against move to their current releases: `@cosyte/hl7` 0.1.8, `@cosyte/ccda` 0.1.6, `@cosyte/fhir` 0.1.8, `@cosyte/x12` 0.1.10 and `@cosyte/dicom` 0.1.11. The peer ranges are unchanged.

## 0.2.1

### Patch Changes

- b19ee05: The DICOM pass now writes De-identification Method (0012,0063) as several Values of at most 64 characters each, so the output no longer carries an over-length LO Value.

  The attribute is LO with value multiplicity 1-n (PS3.6), and PS3.5 Table 6.2-1 caps an LO at 64 characters per Value. The text is now four Values: `Cosyte @cosyte/deid`, `PS3.15 Basic Application Level Confidentiality Profile`, `metadata only`, and `policy "<name>"`. In the policy name, a backslash is written as `/`, since the backslash is the Value delimiter, and every other character outside printable ASCII (U+0020 to U+007E) is written as `?`: the text is written one byte per character, so a control character or a character above U+00FF would otherwise land as a control byte or as the delimiter, and a byte from A0H to FFH is valid only under a declared Specific Character Set, which the pass does not set. A policy name that would take its Value past 64 characters after that mapping is cut to fit and ends in `...`.

## 0.2.0

### Minor Changes

- f36863c: The X12 adapter now decides every element it outputs, so a value shifted by a missing or extra separator, or left where no rule looks, is removed and recorded instead of passed through.
  This changes the default X12 output. A value is kept only when it has the shape its position expects:
  a code the position knows, exactly as written; a valid date in the format the segment declares; a
  number; or, at a trace or control number, a bounded reference. Everything else is removed and recorded
  as a blocked manifest row at its own position:

  - a value that is not a recognized code at `NM1-01`, `N1-01`, `NM1-08`, `N1-03`, `REF-01`, `N4-02` or
    `N4-04`. Such a code also routes nothing: `NM1*pr*...` no longer keeps the party's name and
    identifier, and `REF*f8*...` no longer keeps `REF-02`;
  - a value of the wrong shape at a code, qualifier, date, amount or count position the rules keep, in
    `DMG`, `PER`, `DTP`, `DTM`, `SBR`, `CLM`, `CLP`, `HI`, the retained clinical and financial segments,
    `ST` / `SE`, and the `ISA` / `GS` / `GE` / `TA1` / `IEA` envelope (an `ISA` element becomes blanks of
    its own width). A `DTP-03` that is no valid date in the `DTP-02` format is removed rather than cut to
    its front, a `TM` time of day included;
  - a value at a position no rule names: `NM1-10` onward, `N1-05` onward, `REF-03` onward, and any
    element past the last one a retained segment uses;
  - a free-text component: a procedure description inside a procedure composite, a 999 copy of a bad
    data element (`IK4-04`), the business unit value of a 999 context (`CTX-01-2`);
  - a segment whose identifier the pass does not recognize, removed whole with its identifier, because
    an extra segment terminator or a missing separator after the identifier puts a value there
    (`DMG*D8~19800101*F~`, `NM1ZZMEMBER*X~`). Each value is recorded under a withheld segment id, the
    identifier at element `0`, and the transaction set's `SE-01` is reduced by one for each segment
    removed. This also applies to a real X12 segment the pass has no shape for, such as `PLB`;
  - a segment the parser found outside every transaction set, removed whole with its identifier and
    recorded under `orphan/`, and bytes after the `IEA` that are not blank, recorded at `trailingBytes`.

  A number shape cannot tell a shifted date or account number from an amount, so a shift into a number
  is caught by the position it left empty. A position the TR3s require, or one a qualifier implies (a
  date format implies its date), cannot be empty while a later one holds a value: every value after it
  is removed and recorded, each at its own position. `HI*BH:11:D8::20260118` loses the date shifted into
  `C022-05`, and `CLM**4455667701*150...` loses the account number in `CLM-02` and everything after it;
  `CLP`, `PAT`, `CAS` and every other segment with a number after a required position are checked
  the same way. An `HI` amount or quantity is kept only under a value code (`BE`). A shift left, from
  a missing separator, is caught by the first value that fails the shape of a required position or of a
  code, date or composite position: every value after it is removed, and so is every value back to the
  last such position that held. `PAT-07` keeps only `01`, so `PAT*19******D8*20250117` loses the date
  of death shifted into `PAT-08`. `STC` keeps only its status composites (`STC-01`, `-10`, `-11`) and
  its payment method (`STC-07`), each checked against its code list (the claim status category and
  status codes against the form of their code sources); every date, amount, action code,
  check or EFT trace number and message in it is removed and recorded at its own position wherever it
  sits, because a missing separator can move the adjudication date into the amount before it, where it
  passes as a number and, as the last element, leaves nothing after it to show the shift. A segment's
  required positions are read for its transaction set (`ST-01`): the 270, 271 and 278 `INS` keep
  `INS-17`, and a 278 service line keeps its unit and count with no line charge.

  A date of the individual inside a retained segment (`PAT-06`, `INS-12`, an `HI` occurrence or
  procedure date) is now generalized like `DTP-03`, at its own component. Recognized codes, valid dates
  and amounts on well-formed input keep their output. Because every element is decided,
  `unexaminedResiduals` is always empty for X12, and it now counts from the segment identifier.
  `X12Coord` gains three optional fields, `component`, `envelope` and `segmentRemoved`, which the applier
  reads to rewrite one component or an envelope segment, or to drop a segment. No option passes an
  unexamined value through.

  Each code position is checked against the complete 005010 code list of its data element, never a
  hand-picked part of it: a real code is kept, and anything else is removed. A real code no rule routes
  on keeps its place, and the value it qualifies is removed and recorded: a `REF-01` qualifier on neither
  `REF` table (the 837 `XZ`, the 271 `18`), an entity code on no role table (the 837I `ZZ`), or an `HI`
  qualifier with no code shape the adapter knows. Positions whose codes come from outside X12 (CARC, RARC,
  claim status, NUBC, procedure and diagnosis codes, provider taxonomy) are checked against the published
  shape. A well-formed control of each transaction set (837P, 837I, 837D, 835, 270, 271, 276, 277, 277CA,
  278, 834, 999) keeps every code it carries. The shapes of `CL1`, `STC`, `UM`, `HCR`, `LS`, `LE`, `PRV`,
  `OI`, `DN1` and `DN2` are new.

  New entity codes are classified too: the 278 utilization management organization, the 834 insurer,
  administrator and broker, and the 271 payers and vendors are kept as organizations; the 834 and 271
  family members and representatives are removed like the individual; the plan sponsor (`P5`) and a
  dependent's school (`M8`) are removed like an employer. `GB` is the Other Insured, not a provider: the
  835 Other Subscriber and the 834 responsible person had their name and member id kept, and now they are
  removed and recorded. The 834 case manager and key person (`6Y`, `9K`), the drop-off location (`45`),
  whose 834 name is a person's, and the 837 pick-up location (`PW`) are removed the same way. In an
  `820` premium payment the premium payer (`N1*PR`) is the employer of the members it lists, so its
  name and identifier are removed and recorded like the plan sponsor's; elsewhere `PR` is still a payer.
  `classifyNm1Party` and `classifyNm1Entity` take the transaction set id as an optional second argument,
  and `EMPLOYER_ENTITY_CODES_BY_SET` names the codes whose role changes by set. New `REF`
  qualifiers route the 271, 276 / 277 and 834 member, account and case numbers to removal and keep the
  payer, line and provider references.

  Visible changes on well-formed input: the Other Insured's, the drop-off location's and the 820 premium
  payer's names and identifiers are removed, a 999 loop id such as `2010BA` is kept, a segment the pass has no shape for
  leaves the output instead of staying as an empty shell, with its manifest rows under `<withheld>`
  rather than its segment id, and a patient's weight with no date of death before it
  (`PAT*19******01*145`) is removed. An `STC` keeps its status composites and payment method where it
  kept none, and still keeps no date or amount.

### Patch Changes

- d071557: Name each entry point's module after its import path in the generated reference, and reword source comments that reach the published files so they cite no internal planning notes. No behavior changes.
- 0ba1dba: The FHIR adapter now removes and records a plain string sent where an Identifier or an Address belongs, or at `valueHumanName`, instead of passing it through to the output.

  Before, a resource such as `{"resourceType":"Observation","identifier":"..."}`, a Patient whose `address` list held a string, or an Organization or Location whose `address` (or a contact's) was a string came out with that string unchanged, listed only as an unexamined position. The same held for a string at `locationAddress`, `valueAddress` or `valueHumanName`. Each such item, and a `null` or a number there, is now blocked under the catch-all category and removed, and its manifest row names where it was, at the same path an Identifier, Address or HumanName there would have. The two `address` elements R4 types as a url, an Endpoint's own and a CapabilityStatement messaging endpoint's, are kept as before, and so is a string at `name`. `AuditEvent.agent.network.address`, a string R4 uses for a machine name, an IP address or a phone number, is now blocked and recorded too, since it can identify the person behind an agent. Identifiers, addresses and names sent as objects are handled exactly as before.

- e6b90cd: The FHIR adapter now removes and records a contact's name whatever shape it arrives in, instead of passing a plain string through to the output.

  Before, a string, a number or a list of strings at `Organization.contact.name` or `InsurancePlan.contact.name`, where R4 types a `HumanName`, came out unchanged and was listed only as an unexamined position, and a `null` there came out unchanged and was not listed at all. Each is now blocked and removed, and its manifest row names where it was. The `name` of a `ContactDetail` (the `contact` of every conformance and knowledge resource, the `author`, `editor`, `endorser` and `reviewer` of the knowledge resources, and the `ContactDetail` arms of an open `value[x]`, a `Contributor`'s contacts included) is a string R4 documents as the name of the individual to contact, so it is now removed and recorded as a name, and any other shape there is blocked. A contact sent as a bare string is blocked whole, and a string at `defaultValueHumanName`, `fixedHumanName` or `patternHumanName` is blocked as one at `valueHumanName` already was. An organisation's own `name` and every other plain-string `name` are kept as before.

## 0.1.5

### Patch Changes

- 5cfba61: The type declarations are rebuilt with a newer bundler, and the JavaScript runs exactly as before.
  Built with tsup 9, each declaration file lists its type-only exports in a separate `export type`
  statement, and the shared declaration and JavaScript chunks have new file names. Every subpath
  exports the same names and types as before.

## 0.1.4

### Patch Changes

- afe1b61: The library now refuses an HMAC key shorter than 16 bytes (128 bits), so a caller passing a shorter key gets a new error and must use a longer random key.

  What changes for a consumer:
  - **The refusal.** `createDeidContext` and `createDeidRegistry` throw a `DeidError` with the new fatal code `DEID_KEY_TOO_SHORT` when the key, or an explicit `dateShiftSeed`, is shorter than 16 bytes. Before, any non-empty key was accepted. An empty key is still `DEID_NO_KEY`.
  - **How it is measured.** The length is counted on the bytes the HMAC uses: a `Uint8Array` as given, a string as its UTF-8 bytes (a hex or base64 string is not decoded).
  - **What to use.** 32 random bytes, for example `crypto.randomBytes(32)` or `openssl rand -hex 32`. The message says so, names the minimum, and never carries the key.
  - **Linkage.** A new key gives new surrogates and new date-shift offsets, so output made under the replacement key does not link to output made under the old one.

## 0.1.3

### Patch Changes

- 45298a2: The npm description lists the six formats with a serial comma.
- 4535d4e: The README follows the house layout, with sections for support, security, and contributing, and the installation page names Node 26, which CI now tests.

## 0.1.2

### Patch Changes

- 10fa1df: The six parser peers are now bounded to their 0.1 releases, and an NCPDP Telecom message carrying more than one transaction is refused with a typed error.

  What changes for a consumer:
  - **Peer ranges.** `@cosyte/hl7`, `@cosyte/ccda`, `@cosyte/fhir`, `@cosyte/x12`, `@cosyte/ncpdp` and `@cosyte/dicom` were declared as `>=0.0.0` and are now `^0.1.0`, the releases this package is tested against. A project that pins one of them to a 0.0.x release has to move it to 0.1 to install this version.
  - **NCPDP Telecom.** A transmission that decodes more than one transaction is refused before anything is extracted: a `DeidError` carrying `DEID_FORMAT_UNSUPPORTED` with the new exported message `NCPDP_MULTI_TRANSACTION_REFUSAL_MESSAGE`, and no transformed message, no manifest and no partial output. Before, `@cosyte/ncpdp` 0.1 threw its own `NCPDP_TELECOM_BUILD_MULTI_TRANSACTION_EMIT` from inside the pass, and a 0.0.x parser returned the first transaction alone with the rest dropped. A one-transaction message is de-identified exactly as before.
  - **DICOM output, from `@cosyte/dicom` 0.1.** `@cosyte/deid/dicom` delegates to that package's Annex E pass, which in 0.1 drops the Source Application Entity Title `(0002,0016)` and any File Meta element its typed view does not model, adds Longitudinal Temporal Information Modified `(0028,0303)` = `REMOVED`, and writes its own implementation class UID and version name `(0002,0012)` and `(0002,0013)` in place of the sender's. The unexamined-residual inventory follows the output: it lists `(0002,0012)` and `(0002,0013)` and no longer lists the two dropped positions. The HL7 v2, C-CDA, FHIR, X12 and NCPDP output is unchanged.

## 0.1.1

### Patch Changes

- 0f38708: The Expert Determination support report now titles its category section "Safe Harbor category coverage (§164.514(b)(2)(i) A to R)", writing the range with "to" instead of an en dash.

  Doc comments that ship in the type declarations get the same edit (for example "(A) to (R)" and "1 to 18"), and so does the documentation. No transform, manifest entry, code or option changes. The repository's dash check now refuses the en dash as it already refused the em dash.

## 0.1.0

### Minor Changes

- 6cb30d9: `0.1.0` is the first release of `@cosyte/deid` whose public API we ask you to build on.

  **What is covered, and what you can depend on.** Applying a de-identification policy to a structurally located model of a healthcare document and getting back the transformed model plus a value-free manifest. That means the built-in HIPAA Safe Harbor policy across all 18 identifier categories, `defineDeidPolicy`, the two named profiles and `defineDeidProfile` (which can only tighten a profile), the five transforms (redact, generalize, keyed date-shift, keyed pseudonymize, keyed hash), the adapters for HL7 v2, C-CDA, FHIR R4, X12, NCPDP Telecom and DICOM metadata at their own subpaths, the corpus registry for consistent keyed surrogates and date shifts across documents, the free-text redactor interface, and the Expert Determination support report. Failing closed is part of the contract: an uncertain value is blocked, free text is blocked unless your redactor handles it, and a keyed transform with no key is a fatal `DEID_NO_KEY`. The stable `DEID_*` codes are public API, so renaming or removing one is a breaking change. Node.js 22 and 24, ESM and CommonJS, with type declarations for both, and no third-party runtime dependency.

  **What the version promises.** Until 1.0, a breaking change raises the minor version (0.1 to 0.2), and the changelog entry says what broke and what to change. A patch release (0.1.x) does not break you, so a `^0.1.0` range takes the patches and stops before 0.2.0.

  **What it is not, and what is not covered yet.** A result is "Safe-Harbor-transformed per the configured policy". It is not a certification that data is de-identified and not a compliance claim: the actual-knowledge condition of Safe Harbor stays with you, and an Expert Determination is supported, never rendered. Not covered yet: NCPDP SCRIPT, which is refused with `DEID_FORMAT_UNSUPPORTED`; DICOM pixel data, where burned-in text is flagged and never cleaned; a built-in free-text scrubber; and value-bearing positions no rule names, which are counted as unexamined residuals rather than cleaned. The documentation at https://docs.cosyte.com/deid lists the known limitations in full.

  The repository now carries runnable examples under `examples/`, including the fail-closed cases, run against the built package on every change.

### Patch Changes

- f8b7f56: The guidance pair is now gated: every anchor link from the project guide into its narrative companion
  is checked, and a broken one fails the build.

  This repository's guidance was split in two, a cursor file of rules and traps and a narrative file
  holding the case behind each one, with the first citing the second by anchor throughout. That split
  made the links load-bearing and nothing checked them. Three failures were silent: the narrative file
  ceasing to be tracked, a section emptied down to its heading so a link resolves to nothing, and an
  anchor edited on one side of the pair and not the other. The new check covers those three, on this
  tree, and states in its own header that it covers nothing else.

  It is named for what it checks and asserts no universal. The two-file split was applied widely, so
  the tempting framing is that every repository owes this contract, and that framing is false: several
  carry no narrative file at all, and for those the honest outcome is a written exemption rather than
  an invented file. An overclaiming guard is worse than a narrow one, because it invites a reader to
  trust a promise the tree does not keep. A claim about another repository is not checkable from inside
  this one, and the check does not make one.

  The matcher, the anchor space and the corpus partition were each derived by measuring this tree, and
  none of the three was carried over from a sibling. Two link spellings are live across these packages,
  a path-qualified one and a bare inline-code one, and which dominates is a property of the tree rather
  than of the convention: elsewhere a qualified-only matcher would have reported everything resolving
  while covering three links of thirty-eight, and in another it would have matched nothing at all and
  still exited zero. Measured here with two independent tools before the matcher was written: the
  qualified spelling is the only live one, the anchor space is heading slugs with no explicit anchor
  tags and no headings inside comments, and every link resolved. None of those figures is written into
  a comment, because a figure in prose goes stale unread. The check prints every count on every run.

  Deciding to match one spelling only is safe exactly as long as the other stays absent, so the absence
  is observed rather than assumed. Every file the check opens is censused for the bare shape on every
  run, not just the pair, because a bare link in a third file would otherwise be seen by neither the
  matcher nor the census. A span whose anchor is all decimal digits is a pull-request reference and is
  counted and reported; anything else refuses the run outright and says to re-derive the matcher. The
  same reasoning covers the anchor space: an explicit anchor tag in the narrative file refuses rather
  than being ignored, because a package whose anchors are tags would have every link reported as
  broken by a slug-only reading. Both convert a scoping decision into a measurement that can invalidate
  itself.

  The partition of readable files is UTF-8 decodability, not the presence of a NUL byte, and that is
  the part a copied implementation gets wrong in silence. Three hand-written TypeScript sources here
  embed NUL bytes as domain separators, so a NUL rule drops authored source out of both the matcher and
  the census with nothing to notice; this package had already measured and rejected a binary-content
  predicate elsewhere for the same reason. Git's own classification is a third, different set, calling
  two of those three binary because its heuristic reads only the head of a file, so neither it nor an
  end-of-line listing may be substituted in as a simplification. The count of files read despite
  carrying a NUL byte is printed on the OK line, so a regression to the narrower rule appears as a
  number rather than as silence.

  Failure to observe is separated from failure to comply. Exit 1 means a finding a person acts on: a
  missing file, an emptied section, a broken link. Exit 2 means the check could not honestly report,
  and it is spent on an unreadable or non-regular path, a symlink, an unmerged path, an empty corpus,
  an ambiguous narrative filename, a suspected bare link, an explicit anchor tag, an unterminated
  comment, and on finding no qualified links at all, which on this tree cannot be a clean result. Every
  tracked path is opened or skipped for a named reason and the two sets are reconciled before anything
  is reported, because the likeliest failure of a checker is not a wrong answer but a right-looking one
  over a corpus it never read.

  Twelve cases pin it, each red preceded by an asserted green so that no failure proves merely that a
  fixture was broken. Beyond those, it was run against a file copy of this tree with one real anchor
  mutated: clean, then a failure naming the file, the line and the anchor, then clean again once the
  file was restored. The heading record carries its anchor and its body range together, because a
  control that binds those separately can print OK over an emptied section, having judged the anchor
  unreferenced and the heading empty in two passes that each skipped it. The check reads every tracked
  file with no exemption for its own source or its own tests, since an exemption there is exactly where
  a broken link would hide, so every sample link and sample span in both files is assembled at runtime
  rather than written out.

  A heading inside an HTML comment renders no anchor, so it is suppressed rather than counted, the
  suppressions are reported, and an unterminated comment refuses instead of swallowing the rest of the
  file. Links are matched when spelled in ASCII bytes, which includes a UTF-7 document, since that
  encoding permits a bare hash unescaped.

  It runs from its own script, is reached by the aggregate check and by the test suite, and therefore
  rides the existing required build context and the pre-publish ladder. No new workflow and no new
  required status were added, because requiring a status before its workflow has run on the default
  branch leaves pull requests pending rather than failing, which has cost this repository twice. The
  project guide gained its entry within its existing byte budget, by relocating a duplicated toolchain
  summary into the narrative file where the full version already lived.

  Four things came out under adversarial review, two of them shapes carried over rather than newly
  written. A rejoining step that retried a failed anchor against the following line was deleted: its
  comment claimed it could not manufacture a pass, which is true only of links that already resolved,
  and it was reproduced reporting everything as resolving over a truncated anchor whose continuation
  supplied the missing character. It rescued none of this tree's real links, so it bought nothing while
  opening the one direction the check must never fail in; a link an editor wrapped now fails, and the
  fix is to unwrap it. A sentence generalising about other packages was removed from three places,
  because such a claim is not checkable from inside this one and the convention it asserted is recorded
  as a per-package decision. The closing rule for a fenced block was wrong: any run of the same
  character ended it, so a nested sample closed the outer block on the inner opener and every heading
  after that minted an anchor no renderer produces; the rule is now same marker, at least as long, no
  info string, and no backtick inside a backtick fence's info string, which is the opposite half of the
  same defect. And the missing-cursor-file finding was unreachable behind the no-links refusal, which
  answered a modelled break with a misdiagnosis; both are fail-closed, one is legible.

  A second review pass then caught the remedy's own vacuous control: the nested-sample case aimed at a
  heading that sits inside the sample under the broken rule and the correct one alike, so every one of
  its assertions passed against the unfixed code. It aims at the heading after the inner opener now,
  which is the only one that changes side. A third pass then found that claim overstated in turn: the
  fence rule has four conditions in all, three on the closer and one on the opener, one of those could
  still be deleted with everything green, and three
  documents said each had been checked by exactly the method that disproved it. All four now have a
  case, verified by deleting that condition alone, and each new case was checked by reverting its fix
  and watching the case fail. A control that does not change answer when the fix is reverted is a
  control of nothing, and removing conditions in pairs proves nothing about either one.

  Scope, stated rather than discovered: only the narrative file's basename is compared, so relocating
  it to another directory while the links keep their old prefix passes while every rendered link
  breaks; a file that is not valid UTF-8 is skipped whole and the skip is counted; a link at any other
  file's anchor is out of scope; and a section with a body is not a section with the right body, which
  stays a human judgement.

- 8c0a01f: Count and locate every value-bearing position a pass hands through without examining it, so an empty residual inventory can be told apart from an unmeasured one.

  The library fails closed on _structures_: an unrecognized segment, resource, loop or extension is blocked. It has never failed closed on _positions inside a structure it hands through_, and until now such a position was passed through untouched and recorded nowhere at all. The pass-through is a stated limitation a consumer can filter for; the silence was not, because an Expert-Determination support report whose residual inventories are empty reads the same whether the pass found nothing or measured nothing, and a determiner acts on that emptiness.

  Every de-identification result now carries a second value-free list, `unexaminedResiduals`, beside its manifest. Each record names the position's structural locus, how many values sat there, and the fact that no rule examined it: never a value, never a key, never a date-shift offset. All six format bindings produce it, from the unmapped fields of a retained HL7 v2 segment and the entry dates inside a retained C-CDA clinical body to every value-bearing DICOM attribute the delegated Annex E report does not account for, nested sequence items included. Only positions that carry a value are counted: an attribute or field sent empty is not a residual, and a sequence container is a structure rather than a position.

  The unit is the **position**, never the structure it sits in and never the element it sits on. Retaining a structure names nothing inside it, so a document's envelope is enumerated like everything else it hands through: an HL7 v2 `MSH`, a CDA document envelope, the X12 interchange and functional-group envelope (`ISA` / `TA1` / `GS` / `GE` / `IEA`) and the DICOM Part 10 File Meta group `(0002,xxxx)`. And a rule that reaches one position says nothing about the ones beside it, so a C-CDA `<telecom use="HP" value="...">` whose `@value` is removed still reports its `@use`, which is handed through untouched.

  **What counts as a position is derived from what each parser's model can carry**, not from the places a value usually sits, so the enumeration reaches the carriers that are easy to overlook: XML character data delivered as a CDATA section rather than as text, the comments and processing instructions a document is re-serialized with, a FHIR primitive's `_`-sibling element id travelling beside the value it annotates, a whitespace-only element in a variable-length X12 segment, and whatever a partly rewritten structure keeps, such as the state and country of a generalized address, which are re-emitted exactly as they arrived along with anything riding inside them. A fixed transmission header and the Part 10 File Meta group are read off the parsed object's own fields rather than from a list, so a field a parser's view gains is enumerated the day it appears; one whose standard tag cannot be placed keeps its count under the withheld locus token instead of going unrecorded. The mirror also holds, and matters as much for reading the number: a position the pass **removes** is not counted, because the inventory measures what left the pass untouched.

  The support report gains the matching inventory as a sibling of the retained quasi-identifiers, the count in its disposition roll-up, and a rendering that states in terms whether an empty inventory was **measured and empty** or **not measured at all**.

  **Counting is not removal.** Nothing is scrubbed, generalized, blocked or otherwise transformed on account of the measurement, and every transformed document is byte-identical to what the same input and policy produced before it. A position no rule examined also has no established Safe Harbor category, so it is attributed to none of the 18 and moves no category total: a clinical code, a dose unit and an order status all sit at positions like these.

  Two fail-safes ride with it. A position whose structural locus cannot be expressed is still counted, under a withheld locus token, so losing the "where" never also loses the "how many". And a structure whose value-bearing positions cannot be enumerated fails the pass with a new typed `DEID_POSITIONS_UNENUMERABLE` fatal naming the structure, rather than emitting a zero or a partial count a reader would take for a clearance.

  Both code registries are additions-only: `DEID_POSITION_UNEXAMINED` and `DEID_POSITIONS_UNENUMERABLE` are new, and `DEID_RESIDUAL_RETAINED` still means exactly what it did, the residual of a value the pass examined.

- 210a19f: Declare the DICOM de-identification method in the standard's own machine-readable vocabulary, so a receiving archive can branch on a code instead of parsing an English sentence.

  PS3.15 E.1.1 asks that Patient Identity Removed `(0012,0062)` be set to `YES` and that, additionally, "one or more codes from CID 7050 'De-identification Method' corresponding to the Profile and Options used" be added to De-identification Method Code Sequence `(0012,0064)`, "and/or a text string describing the method used" be added to De-identification Method `(0012,0063)`. The DICOM pass wrote the sentence and nothing else. The `and/or` made that conformant, so this buys machine-readability rather than fixing a defect: a downstream archive cannot branch on prose, and the one thing it could read was the one thing that was not there.

  The pass now writes both. The coded terms for the profile it applied go into `(0012,0064)` on the de-identified dataset and in the re-serialized bytes, beside a `(0012,0063)` text and a `(0012,0062) YES` marker that are unchanged byte for byte. Nothing about what is removed, kept or remapped changes: this is a declaration, and every transformed document is identical to what the same input and policy produced before it once the added element is taken back out.

  **Only published terms are ever emitted.** Every Code Value, Code Meaning and Coding Scheme Designator comes from the thirteen rows of CID 7050 (context group `1.2.840.10008.6.1.925`, version `20170914`), transcribed verbatim, including the two longitudinal-temporal meanings that read oddly and are published that way regardless. Nothing is composed, abbreviated or paraphrased, and no term outside that table reaches the dataset or the result.

  **A withheld option is declared on the result and never in the sequence.** The standard's words are "corresponding to the Profile and Options **used**", so a term inside `(0012,0064)` asserts that the option was applied, and writing a withheld one there would tell an archive the opposite of the truth. Every Annex E option this adapter can name now carries exactly one of applied or withheld on the result's `optionDeclarations`, none left undeclared. Under the default policy all twelve are withheld, the two pixel options included: this is a metadata-only pass, and saying so in coded form is the machine-readable half of a burned-in-pixel hazard it already flagged in prose.

  **The scope of replacement-UID referential integrity is a value now, not a docstring.** With no shared cache it is guaranteed only within the single call, and `uidReferentialIntegrity.scope` says `"single-call"`; supply a shared `uidMap` and it says `"caller-supplied-cache"` and reaches every call that shares it. The two cases are told apart by reading a field rather than by remembering which arguments were passed, and the same fact is carried as one PHI-free sentence for a disclosure record.

  **It refuses to declare rather than declare wrongly.** A coded term is acted on by downstream systems without a human, and a study released on a false coded claim cannot be un-released, so both failure modes return nothing at all. A profile or option the vocabulary cannot name, or that no single row names, aborts the pass with a new typed `DEID_DECLARATION_UNNAMEABLE` fatal naming it, before any dataset or bytes exist. And the run re-parses what it serialized and compares the terms read back against the terms it declared, aborting with `DEID_OUTPUT_INVALID` rather than handing back output stamped `Patient Identity Removed = YES` carrying a declaration it cannot verify. That verification earned its keep immediately: under Implicit VR LE the sequence has to be written in its undefined-length form, because the defined-length form parses back carrying no items at all.

  **A De-identification Method Code Sequence the input carried is dropped, not merged with.** Its items are unaudited bytes from an untrusted file, Code Meaning is free text, and no de-identification rule inspects that sequence's contents, so keeping any of it would put unexamined input text inside output stamped `Patient Identity Removed = YES`. The loss is disclosed rather than made silently, by a value-free `DICOM_INPUT_DEIDENTIFICATION_METHOD_CODES_DROPPED` warning whose message is a constant and therefore carries no Code Value, no Code Meaning and no other text read from the input.

  The fatal registry is additions-only: `DEID_DECLARATION_UNNAMEABLE` is new, and every existing code means exactly what it did.

- bfacbb5: The em dash is now gated: no tracked file, pull-request title, body or commit message here may carry
  U+2014, and the text that already did has been rewritten.

  The rule is a standing brand directive and it names commit messages explicitly, so a one-time sweep
  would have regressed the first time somebody pasted a paragraph from somewhere else. Every sibling
  package in this suite already carried the gate; this one did not, and its prose had accumulated
  ninety-four occurrences across its guidance files, its narrative companion, its pointer checker and
  two source doc comments. All ninety-four are gone, rewritten as plain hyphens. No exported symbol, no
  signature, no policy decision and no de-identification behaviour changes: the diff is a checker, a
  workflow, a test suite and prose.

  TWO SCANS, KEPT SEPARATELY ADDRESSABLE ON PURPOSE. The tracked-file scan and the message scan run as
  two jobs producing two check-run contexts, because they guard text with different trust profiles.
  Nothing outside this repository can put a character into a tracked file, so a finding there is always
  something an author here wrote and clearing it is always an edit inside this tree. A pull-request body
  is different: a bot composes one by pasting upstream release notes, and no edit here prevents it. A
  sibling shipped both halves as one job, found the message half noisy and exempted the whole job, which
  un-protected the half that guards what a consumer reads. Splitting them at the start is what keeps any
  future decision about the message half from reaching the other one.

  WHAT IS OUT OF SCOPE IS OUT BY A RULE WITH ITS REASON, NEVER BY A PER-OCCURRENCE EXCEPTION. There is
  no allow-list in this checker and no way to spend an exception on a single finding. Three rules, each
  of which fails the run when the thing it names stops existing, so a stated scope cannot drift into a
  hole: the vendored sibling tarballs, which are compressed bytes rather than text authored here and one
  of which carries the banned sequence inside its compressed data by coincidence; byte-exact test
  fixtures, whose contents are the subject the de-identification suites assert against, so that rewriting
  one would change what a test claims to prove; and the frozen changelog archive below its divider, which
  is pinned byte for byte by a digest in the test suite and has already been published inside shipped
  tarballs. The narrowing there is the frozen archive and nothing else. Everything above the divider is
  scanned, and so is every changeset, which is the source from which the generator writes that region, so
  the character cannot enter it without this gate seeing it first in the file an author actually edits.

  THE CHECKER PROVES IT CAN SEE BEFORE IT REPORTS. It self-tests on every run: that the pattern matches
  the banned character as a single character, which is an encoding test as much as a pattern test, since
  under a non-UTF-8 locale the same escape means something else and every tree reports clean; that it
  matches no other member of the dash family, so widening the rule stays a decision somebody takes rather
  than a side effect of editing a regular expression; and that the real scan path locates a seeded
  occurrence at a known line of a known file and reports nothing on a clean one. A green from a detector
  that was never shown able to fail is worth nothing.

  The message half refuses rather than reporting clean when it cannot read the whole commit range, in
  four shapes: no range given, a shallow clone, a commit absent from the clone, and a range resolving to
  zero commits. That is the failure this half is most exposed to, because a shallow checkout is the
  default and a shallow clone does not contain the base commit, so the enumeration returns nothing, which
  is byte-for-byte what a clean pull request looks like. Pull-request text reaches the checker through the
  environment and is written to a file before it is read, never interpolated into a command, so a title
  full of shell metacharacters is scanned as the data it is.

  Sixteen cases pin all of it, every failure preceded by an asserted pass so no red proves merely that a
  fixture was broken: both directions of each exclusion rule, a missing archive divider, a stale
  exclusion, the occurrence count against a line holding two, a genuinely shallow clone rather than a
  simulated one, and a hostile title that is reported verbatim and executes nothing.

  Two known limits, stated rather than discovered later. The corpus is the index, so a file is invisible
  until it is staged and a clean local run over unstaged work proves nothing about what the build sees.
  And no status is required by this change: adding one is a repository settings act with a precondition,
  and requiring a context before its workflow has completed on the default branch leaves pull requests
  pending rather than failing, which has cost this repository twice already.

  One assertion elsewhere moved rather than disappearing. The narrative file's own top heading held one
  of the occurrences, and the anchor-slug case built on it proved that a deleted glyph between two spaces
  leaves both spaces behind as a double hyphen. Rewriting the heading would have retired that proof
  silently, so the case was re-derived against the new heading, where a kept hyphen pair between two
  spaces yields a run of four and pins the keep class as well, and the deleted-glyph shape was given a
  case of its own using a marker glyph this repository actually leads its rules with.

- 5e02223: The individual's employer is now de-identified as the individual's, in both formats that type one. 45 CFR 164.514(b)(2)(i) removes "the following identifiers of the individual or of relatives, **employers**, or household members of the individual", and the tree held both readings at once: the X12 map filed entity-identifier code `36` under provider/organization retention ("an organization, not the individual") while the same file removed `SBR-04` because "Safe Harbor removes the individual's employer", and the HL7 v2 map named two of the thirteen employer-bearing GT1 / IN1 / IN2 positions the v2.5.1 financial segments define. An employer name, address or phone inside a retained guarantor or insurance segment therefore rode through untouched and recorded nowhere.

  **X12.** An `NM1` or `N1` party whose entity-identifier code is `36` is now a Safe Harbor subject on exactly the same footing as a patient-side party: its name components are removed as category (A), and its identifier is routed by the sibling identification-code qualifier, failing closed to the (R) catch-all when that qualifier is not a member-number one. `PROVIDER_ENTITY_CODES` no longer contains `36`; the new `EMPLOYER_ENTITY_CODES` does. Every other entity code's disposition is unchanged, pinned by a negative control over the provider, facility, payer, payee, submitter, receiver and clearinghouse codes that asserts the serialized segment is byte-identical. `SBR-04` is still removed: the contradiction is resolved by bringing the employer inside Safe Harbor, never by relaxing a removal that was already correct.

  **HL7 v2.** Nine positions the map did not name are now acted on under the category their v2.5.1 data type carries and recorded with their structural locus: the guarantor's employer name (GT1-16), address (GT1-17, reduced to the safe 3-digit ZIP) and phone (GT1-18), the guarantor employer identification number (GT1-29), the insured's group employer id and name (IN1-10, IN1-11), the employer contact person's name and phone (IN2-49, IN2-50), and the insured's employer phone (IN2-64). `IN2-70` types an organisation rather than a value, so it goes through the same party-role test the X12 adapter applies to a party and fails closed, taking the organisation's name and its identifier together. The mirror control is pinned too: the coded employment status (GT1-20) and the insurer's own company id, name, address and phone (IN1-3/4/5/7) are unchanged, because none of them is the individual's, a relative's or an employer's identity.

  **A retained party now says why it was retained.** Leaving a party in place used to produce no record at all, so nothing could name the role that placed it outside the regulation's scope clause. A retained party now emits a value-free manifest entry at its own structural locus, carrying the new stable disposition code `DEID_PARTY_ROLE_RETAINED` and the new additive `partyRole` field: the role code the pass classified on, taken from a table this library ships, never from the document. The entry carries no name, no identifier and no other value, and the marker fails closed both ways: a locus that carries a value is blocked rather than retained, and free text or unrecognized structure can never be re-labelled into it. It is deliberately not the `DEID_RESIDUAL_RETAINED` code, so a party outside the scope clause never joins the determiner's retained-quasi-identifier inventory, which is about residuals of the individual's own identity.

  **The role test is one shared rule.** `classifyPartyRole()` answers, for a party's role code and a format's own role table, which side of the scope clause the party sits on, and treats an absent, empty or unrecognized role as unknown, which is handled exactly like a subject. Both adapters run it, so "an employer is inside the clause" is a single fact rather than a coincidence between two maps.

  **Boundaries, stated rather than left silent.** Two employer surfaces remain out of reach after this change and the shipped documentation names both: an employer named only in free text, which an opt-in consumer redactor reaches and this library never does, and an employer carried as a separate `Organization` resource in a FHIR graph, where no role is typed at the position. The guarantor's employer organisation name at GT1-51 is likewise not among the positions this pass names.

- 0c8570b: Act on a FHIR person name and postal address by the element's own datatype rather than by the type of the resource carrying it, and refuse an NCPDP SCRIPT document outright instead of documenting it as deferred.

  Which resource a person's name or address ends up on is a choice the producing system made, not a fact about the document: the same home address arrives at `Patient.address` from one sender and at `Location.address` from a home-health sender. The FHIR pass decided by enclosing resource type, so a `HumanName` on an `Organization.contact` and an `Address` on a `Location` were treated as administrative content and handed through in the clear, and a consumer's coverage depended on how their producer shaped the document. It does not any more: outside a person resource a `HumanName` is removed and an `Address` is reduced to the same safe three-digit ZIP (or `000` for a restricted prefix, street and city and every other sub-state part dropped) that a person resource's address already got, wherever the graph puts it, inside contained resources and `Bundle` entries too. `Organization.contact.name` and `Location.address` are no longer stated as out of scope. Inside a person resource the demographic map decides as it always has, which is a narrower reach and is stated below.

  **Positive classification is closed, because the mirror defect destroys clinical meaning.** An element is a `HumanName` only when every property it carries is one FHIR R4 defines on `HumanName`, at least one of them is a marker property (`family` / `given` / `prefix` / `suffix`), and that marker holds the exact value shape the standard gives it: `family` a single string, the other three repeating. An `Address` the same way, with `line` repeating and `city` / `district` / `state` / `postalCode` / `country` single. All three halves earn their place. Without the closed half a marker beside an unrelated sibling would decide. Without the marker half a `CodeableConcept` carrying only its `text` would classify, and that shape is an observation code, a dose unit or an order status far more often than it is a name. Without the value-shape half a marker's bare name would decide, and the standard hands two of those ten names to elements outside the two datatypes, on backbones whose every child is optional, so a conformant instance carrying nothing but the marker would be closed, marked and destroyed whole.

  **The shape is read per marker, and that is the whole of the discrimination.** The several elements called `country` are coded concepts where an address's `country` is a string. A numbered workflow step and a questionnaire item each carry a `prefix` that is a single string, where a name's `prefix` repeats; two of those backbones have no mandatory child at all, so a step carrying nothing but its prefix is conformant, and the shape is the only thing that tells it from a person's name. The rule leans on no sibling those other elements happen to require: that would be an assumption about the document, and this pass validates no conformance, so an instance that omits an optional-in-practice child is not thereby a person. An organisation's own `name` stays a plain string and is untouched, a conformant questionnaire item and a conformant workflow step stay untouched, and a document carrying none of the newly reached elements comes back byte for byte as it went in, with the same manifest and the same residual inventory.

  **A newly reached element the pass cannot read faithfully is removed whole, never partly retained.** A `postalCode` that is not a whole zip code fails closed rather than yielding its first three digits, because a four-digit value still has three of them and keeping them would retain a fragment of something that was never a ZIP. An unexpected shape where R4 types a string at a part the reduction re-emits verbatim does the same, and takes the street, city, state, country and ZIP with it. At an element name the standard itself types as one of the two datatypes - `name`, `address`, the choice-type `locationAddress`, an open `valueAddress` or `valueHumanName` - any complex the classifier cannot pin down is blocked whole rather than descended into: a text-only representation with no part to key on, a name or an address carrying some property R4 does not define, and equally one whose every property is foreign to both datatypes. The standard promised a name or an address at that position and the pass could not read the one it was given, so the boundary is readability rather than which keys happen to be present, and adding an unrecognized sibling to an element that was already unreadable does not unblock it. Exactly two conformant backbones share one of those element names, a medicinal product's name and a substance specification's name, and each is excluded positively by the property the standard makes mandatory on it together with that backbone's own closed property set; a plain string at one of those names is never a candidate, which is what leaves an organisation's own name and an endpoint's address untouched. Every one of those dispositions is recorded.

  **The measurement stays honest.** A position the widened sweep now examines leaves the unexamined-residual inventory, and every position it still does not examine stays in it, so an empty result is still readable as measured-and-empty rather than as a pass that measured nothing. The unexamined count is expected to fall where the sweep newly reaches: a swept element is examined and recorded as a unit, so one manifest row can replace several inventory positions, and the two published counts are not meant to add up to a constant.

  **NCPDP SCRIPT is refused rather than described as deferred.** The parser surface re-serializes only the modeled fields, so a round-trip drops every unmodeled element, and its patient model carries no address, phone or patient identifier: a partial pass would hand back a document a consumer reads as transformed while unmodeled identifiers rode through it. That has always been documented, but a caller who handed SCRIPT XML to a Telecom entry point got whatever the Telecom parser made of the bytes, not a stated no. Both entry points now refuse, before anything is parsed, with a typed `DEID_FORMAT_UNSUPPORTED` naming the format and the parser-surface reason, carrying no byte of the document, and returning no transformed document, no manifest and no partial output of any kind. Telecom callers are unaffected, and nothing here reaches into the SCRIPT parser surface it declines.

  Five surfaces are stated as residuals rather than left implicit. Three because the standard types no person at the position: a `ContactPoint` outside a person resource, an organisation's own `name`, and the individual's employer carried as a separate `Organization` resource. The fourth is the stated cost of the closed, shape-read classification: a name or an address carrying a property R4 does not define, or carrying its only marker at a value shape the standard does not give that marker, at an element name the standard does not type as one of the two datatypes, is passed through and counted as unexamined, because at any other name that same evidence is routinely a conformant structural element rather than a person. At an element name the standard does type as one of the two, neither half is a residual: whatever the classifier declines is blocked whole. The fifth is the scope of the sweep itself: inside a person resource the demographic map decides, so a name or an address at a person-resource property that map does not list is passed through where the same bytes on an organisation are removed. The fatal registry is additions-only: `DEID_FORMAT_UNSUPPORTED` is new, and every existing code means exactly what it did.

- d856197: The `limited-data-set` preset now gives a research consumer the geographic granularity 45 CFR 164.514(e)(2)(ii) actually permits, instead of carrying the regulation's name while applying Safe Harbor's stricter geography. Until now every address a limited-data-set pass touched was reduced to a three-digit ZIP prefix, or to `000`, losing the town, the State and the full zip code the regulation explicitly allows a limited data set to keep. A consumer either accepted unusable geography or hand-built an options bag that nothing checked.

  **164.514(e)(2)(ii) is the only PARTIAL exclusion in the list of sixteen.** It removes "postal address information, other than town or city, State, and zip code", so those three named parts survive and everything else in the address does not. A new retention class, `limited-data-set-geography`, expresses exactly that, and the shipped preset carries it alongside `encounter-dates` and `encounter-identifiers`. Under the HL7 v2 pass a mapped address (PID-11, NK1-4, NK1-32, GT1-5, GT1-17, IN1-19) now emits its town or city, its State and its **whole** zip code, and drops the street address, any second address line, the county or parish, the census tract, the other geographic designation and the country. The county-code field (PID-12) and the birth place (PID-23) are removed under every profile, because the clause names neither. The allowance follows the party list the clause opens on, so the patient, the next of kin, the guarantor, the guarantor's employer and the insured are treated alike.

  **The zip code is kept WHOLE, and that is deliberate.** The initial-three-digits rule and the `000` substitution for a sparsely populated prefix are 164.514(b)(2)(i)(B), Safe Harbor's rule, with no (e)(2) counterpart: (e)(2) states no digit limit and no population condition. A restricted-prefix ZIP is therefore carried in full under this class, and is still reduced to `000` under Safe Harbor, which is untouched everywhere it applies.

  **The class permits named PARTS, never the category.** `GEOGRAPHIC` stays on `LIMITED_DATA_SET_DIRECT_IDENTIFIERS` and `isRetainableCategory()` still refuses it, because a partial exclusion is not a whole-category one. The only route past that guard is the new `isRetainablePart()`, an allow-list on all three of the class, the resolved category and the part name (`LIMITED_DATA_SET_ADDRESS_PARTS`), so a marker naming a county or a precinct is transformed exactly as if it were absent. `GenericLocus` gains an optional `retainedPart` for adapters that address one such part at its own structural locus.

  **Nothing widens by omission.** The class is reachable only by naming it. A profile or an options bag that does not list it reduces every address exactly as before, including the `000` substitution; options built by hand from a profile's `policy` alone keep nothing; and a profile derived from the Safe Harbor base still may not add the class, while one derived from the limited-data-set preset may drop it and fall back to Safe Harbor geography. The widen-never-narrow contract is unchanged.

  **It fails closed, and it never reports a retention it did not make.** An address whose zip code is not a whole zip code (`isRetainableZipCode()`: five digits, optionally with the ZIP+4 add-on) is not partially kept: the locus falls back to the Safe Harbor generalization, which drops the whole address repetition when it cannot read a prefix. Every part that IS kept is recorded as a `DEID_RESIDUAL_RETAINED` residual located to its own field, repetition and component, so it reaches the Expert-Determination support report's inventory; nothing that was dropped or blocked is recorded as retained.

  **A profile that DECLARES the `limited-data-set` standard is now checked against the regulation's own list.** A retention class beyond `LIMITED_DATA_SET_RETENTION_CLASSES` is a fatal `DEID_PROFILE_INVALID` naming the offending class, raised both where a profile becomes engine options and where it is used as a derivation base, before any locus is transformed. The reserved `safe-harbor` label refuses this class on both of its surfaces too: a policy so named, and a profile declaring that standard.

  **Two limits, stated rather than discovered.** The geographic allowance is honoured by the HL7 v2 pass **alone**; the C-CDA, FHIR, X12, NCPDP and DICOM adapters do not read retention classes and reduce an address exactly as Safe Harbor does, which is the stricter direction. And on **dates** the preset stays deliberately stricter than 164.514(e)(2), which names no date and so permits full precision: it date-shifts them anyway, because moving an existing consumer from shifted dates to real ones is the direction no re-run undoes. Both are now stated in the preset's own machine-readable description and on the published limitations page.

- 467b83f: The PHI scan now refuses a run that enumerated a target and never read it, which retires the one whole-file bypass this package shipped.

  It was the last way a target could leave the corpus quietly. The enumeration produced it, the
  whole-file bypass flag subtracted it, and the run then reported on what was left while spending an
  exit code that is a claim about the whole invocation. A corpus whose only violator was the withdrawn
  file printed `OK, no hits` and exited 0, which is a clean verdict about a file nothing had opened.

  The rule keeps two ledgers: the enumeration, taken before the subtraction, and the set of paths the
  scan actually opened. What is in the first and not the second refuses the run with the code that
  means the scan could not be performed, in every mode and on both routes of the all-mode sweep. It
  runs after the hits are reported, for the same reason every other refusal here does: a refusal must
  not swallow a real hit, and the run carrying a withdrawal is exactly the run most likely to have
  found something elsewhere. Exit codes 0, 1 and 2 keep their existing meanings.

  The flag, the audit log and the rejection gate are all kept, so an attempt is recorded and refused
  rather than silently honoured. The subtraction is kept as well, and is separately asserted: the
  withdrawn file must still not be scanned, because a refusal is not permission to report the values
  inside the file it refuses over. A withdrawal the run never enumerated withdraws nothing and so
  refuses nothing, which is the honest answer rather than a hole, and a flag that could never subtract
  anything is still rejected up front.

  The consequence is that there is no whole-file escape left. The scanner's own test suite was the one
  file exempted, because its positive cases are necessarily real-looking violators, and it is now swept
  like every other module. Its fixture documents carry a substitution site at every identifying
  position, which the scanner already reads as a hole rather than a value, and the two cross-cutting
  floor shapes are assembled at run time from pieces that are not themselves the shape. Every case
  still hands the scanner byte-identical content; only the module on disk changed.

  Nothing was weakened to achieve that, and the cross-cutting floor specifically was not. Teaching that
  floor to consult declared identifier tokens was available and was refused: such a declaration is
  global and route-blind, so it would stop the shape being reported in every file and on every route,
  in the package whose whole job is removing identifiers. A shape declared nowhere in the allow-list is
  still a hard hit, and the suite asserts both that it reds and that no declaration was added to make
  the suite pass.

  Also in this release: the advisory override for the YAML parser moves to the extended range the
  advisory now carries, with the lockfile regenerated to agree, and a `pnpm-workspace.yaml` declares a
  publication cooldown and a no-downgrade trust policy. Both settings postdate the package manager
  version this repository pins, so that file decorates rather than defends until the pin moves, and it
  says so in its own words. It declares the repository root as its only package because the pinned
  package manager refuses a settings-only file, so the set of packages resolved is unchanged.

  Nine cases added, five of them red against the previous scanner and the rest controls on the
  retirement: that no shipped invocation passes the flag, that the audit log records no entry, and that
  the formerly exempted suite now scans clean on its own.

- ab50754: The PHI scan now reads the bytes git carries, as a union with its working-tree walk.

  The all-mode sweep walked three declared roots off the working tree, which is a claim that depends on
  the working tree being honest and on the corpus sitting where the roots point. Five states were
  reproduced on the previous commit, each printing `[phi-scan] OK, no hits` at exit 0 over a synthetic
  HL7 message carrying a patient name, a birthdate, an MRN and a dashed SSN: decoy content at a tracked
  path, whose committed bytes carry the payload and whose working-tree bytes are clean; a tracked path
  outside every root, of which 25 non-markdown ones exist here and no route had ever opened one, 19 of
  which this adds; a root
  emptied or deleted from the working tree with its files still tracked, which for this package meant
  deleting all three left the sweep reporting clean over the entire corpus; a tracked symlink or
  gitlink outside every root; and an empty index, against which the route has nothing to read. All five
  now report or refuse.

  It is a union, never a replacement. No root was narrowed, no clause dropped, and a file the walk
  reads is still read off disk with exactly the two views it had, so this route only ever adds bytes. A
  blob whose bytes the walk provably already scanned is skipped by byte comparison, so nothing is
  reported twice. The skip is deliberately not a stat, an mtime or a hash, because those are what a
  decoy defeats, and line endings are deliberately not normalized before it: that compares a derived
  form, and a decoy differing only in what the normalizer erases would then be skipped.

  The mechanism is written down in exactly one place, at `buildTargetsForIndex`; every other surface
  states only the consumer-facing property. Every refusal runs after the walk has been scanned, because
  a refusal must not swallow a real hit: refused first, the run would be strictly worse than before for
  one input, exit 1 naming every locus becoming exit 2 naming nothing. The exit code is still 2, since
  an incomplete sweep is not a verdict whatever it found on the way. Exit codes 0, 1 and 2 are
  otherwise unchanged, and `--staged` is deliberately untouched: it is this package's pre-commit hook,
  so its scope decides what a commit is blocked on, which is a hook decision and not a rider on this.

  `vendor/` is excluded from the new route as a literal path rather than a predicate, honouring a scope
  declaration this scanner already carried. Those six entries are third-party packed tarballs; they are
  gzip, so their text is compressed and no detector here can read it without decompressing an archive.
  With the exclusion removed the sweep reports 45 hits across all six and exits 1, being 44 spurious
  pharmacy-claim field tokens and one spurious email address, because the detector that splits on the
  0x1C/0x1D/0x1E control bytes finds them throughout compressed data. A binary-content predicate was
  measured and rejected instead: two hand-written TypeScript sources here embed NUL bytes as HMAC
  domain separators, so git's own heuristic calls them binary and a predicate would have dropped them
  out of the very decoy defence this adds. The `.md` and `vendor/` rules are both applied last, after
  the mode refusals, so naming a symlink `vendor/x.tgz` or `x.md` cannot buy it a pass: git carries a
  link's target path, which is itself an identifier surface.

  What this does not widen, stated because it would be easy to read the other way: markdown is exempt
  on both enumerating routes and on this one, as it already was, so the documentation set remains a
  published surface this gate does not scan. An explicitly named path is still scanned, whatever it is
  called. Sixteen of the documentation set's seventeen tracked files are markdown, and this adds only
  the navigation config beside them.

  One floor hit surfaced, and it is not patient data: the package manifest's `author` field carries a
  company mailbox at our own domain, registry metadata that already ships in every published tarball.
  It is declared in the allow-list rather than narrowing the sweep back to where it could not see the
  file, and the cost is stated with it, because such a declaration is global and route-blind. A
  positive control puts that manifest at the same out-of-root path in a throwaway tree and strikes the
  declaration, so the same corpus reds at exit 1: the green is earned by the declaration rather than by
  the file never being opened. The address is deliberately not written out in the allow-list's own
  comment, which sits inside a scan root; an earlier draft that spelled it out made that file red too,
  and a control that reds on two files cannot tell which one it read.

  That declaration is also the one place this change makes the gate see less rather than more, so the
  word union is worth pinning down: it is a union of BYTES, not of detections. The sweep gains 19 files
  it never opened, and separately the email floor stops firing on one exact domain, in every file and
  on every route. Both halves are stated where they are decided.

  20 cases added, 15 of them red against the previous scanner and the other five negative controls on
  the union and exclusion boundaries. The suite's throwaway-repository helper now commits its baseline,
  because an empty index refuses.

- 759b2b7: Dates inside the HL7 v2 segments a pass hands through are now transformed, blocked or kept by a named retention class, and every one of those outcomes is in the manifest. Before this change a `safe-harbor` pass returned full-precision timestamps from those segments with no manifest entry at all: the admission-precision stamps in EVN, PV2, PR1, RXA, RXD, FT1, TXA and SPM that the published limitations named, the order dates in ORC (ORC-9 Date/Time of Transaction, ORC-15 Order Effective Date/Time) that they did not, an OBX-5 the message itself typed as a date, and the OBX segment's own reference-range, observation and analysis timestamps (OBX-12, OBX-14, OBX-19), which a result message carries on nearly every observation. A date other than the year, directly related to the individual, is what 45 CFR 164.514(b)(2)(i)(C) removes, so emitting one under a policy named `safe-harbor` was the leak the name promises to prevent, and emitting it unrecorded broke the second promise: if it is not in the manifest, the library did not do it.

  **How a date is decided.** An HL7 v2 message does not declare its field datatypes, so the classification cannot come from the wire and must not come from the shape of a value: guessing would flag an eight-digit numeric result as a date and would miss a date that does not look like one. It comes instead from a committed, value-free enumeration of every position the **HL7 v2.5.1** segment definitions type `DT` or `TS`, plus the date/time components of the composites they define. It is complete over every segment whose bytes a pass can hand through, rather than over the segments a limitation happened to name: the retain-list, plus `OBX`, which is handed through by its own `OBX-2` value-type branch instead of by that list. Being handed through, not being named by a list, is what makes a date position inside a segment reachable; a segment that fails closed is blocked field by field and can carry nothing forward. Each row carries the chapter, the field, the component, the datatype and the position's own name, so a reviewer re-derives a row instead of trusting it. `HL7_DATE_LOCI`, `HL7_DATE_LOCUS_VERSION`, `HL7_PASSED_THROUGH_SEGMENTS` and `OBX_DATE_VALUE_TYPES` are exported from the `hl7` subpath. `OBX-5` is the one date position the message types for itself, at `OBX-2`. What the pass RETAINS is unchanged: no segment was added to the retain-list.

  **The version is fixed at 2.5.1 and is never re-read from `MSH-12`**, so identical wire bytes yield an identical set of positions whatever a sender declares. The price is stated rather than hidden: a position only some other version types as a date is a residual, as is a retained segment v2.5.1 does not define, and so are the file and batch envelope headers, which number their fields from a leading delimiter.

  **Each position is acted on at its own unit.** A `DT`/`TS` field is acted on as a field. A date inside a composite, a specimen collection range, an order's quantity/timing, a discharged-to location's effective date, is acted on as that **component** only: the field around it is never emptied and every sibling component keeps its bytes and its ordinal. A repeating field gets one locus **per repetition**, so an unreadable repetition is emptied while the one beside it keeps its value and its position. The manifest path carries all three, so two date components of one field never share a path and never aggregate: `ORC-9[0]` is a field, `SPM-17[0].2` is a component, `OBX[1]-5[0]` names the repetition.

  **What each policy does.** Under a policy named `safe-harbor` a date is reduced to its four-digit year, or emptied when the transform cannot read one; there is no second, shape-based year reader beside it, so free text sitting in a date field is blocked rather than mined for a year. Under a date-shift policy a date is shifted by the same per-patient offset as every other date in the message, and a value whose encoding that transform does not accept, including a legitimately reduced-precision year or year-and-month, is **blocked**: never expanded into a fuller instant, never year-shifted, never passed through. None of the newly classified positions is retainable under either shipped profile, and no retention class was added, renamed or removed.

  **A transformed message that does not round-trip through its own parser is now a fatal `DEID_OUTPUT_INVALID`** rather than a returned document. That is an addition to the fatal set; nothing was renamed or removed. It is reachable where it was not before, because emptying a date locus is a change to the wire that passing one through was not.

  **Corrected claims.** The HL7 guide and the Known Limitations page now say that dates inside the segments a pass hands through are acted on and recorded, name the set those segments form and the version the classification is fixed at, name the residual that version choice leaves, and correct the over-scrub sentence that claimed every structured OBX value survives byte-identical: the date-typed subset does not, and neither do the OBX segment's own date/time fields, while the result, its units and its reference range beside them are untouched. What genuinely remains is named in its place: the non-patient person names in PV1-7/8 and OBR-16, the date/time components carried inside a person-name or address composite, and every other unacted non-date position.

- ba257b9: The `safe-harbor` policy now actually removes the encounter loci Safe Harbor requires it to remove. Seven identifying values previously survived a `safe-harbor` pass byte-identical, with no manifest entry at all: the visit number (PV1-19), the admit and discharge dates (PV1-44/45), the observation date (OBR-7), the diagnosis date (DG1-5), and the placer and filler order numbers (OBR-2/3, ORC-2/3). Retaining an HL7 segment retained every field inside it, and nothing carved these back out.

  45 CFR 164.514(b)(2)(i)(C) requires removal of all elements of dates except year that are directly related to an individual, and names admission and discharge dates in the regulation text itself; a visit or order number is a unique identifying code the (R) catch-all reaches. A policy named `safe-harbor` that returned them was a trap for anyone who trusted the name, so this is a deliberate breaking change while the package is pre-alpha.

  **What changes.** Under `SAFE_HARBOR_PROFILE` the four dates now generalize to their year and the five identifier loci are removed as category (R). Under `LIMITED_DATA_SET_PROFILE` all seven are kept unchanged, because 164.514(e)(2)'s limited-data-set exclusion list enumerates sixteen direct identifiers, contains no date, and has no catch-all. The split is expressed by two named retention classes, `encounter-dates` and `encounter-identifiers`, on the new `retainedLoci` field of a profile.

  **Retention takes three independent keys, and a missing one always means the transform runs.** The adapter must propose a class for the locus; the configured options must list that class, so an adapter can never retain anything by itself and an options bag that omits `retainedLoci` keeps nothing; and the resolved category must be one a limited data set may carry at all. That last key is the one that matters most in practice: `PV1-19` is a CX list, and a visit-number field routinely carries a medical record or account number typed as such by the standard's own CX-5 identifier-type code. Both are named by 164.514(e)(2), so both are now routed through the identifier-type code and transformed, and an `MR`-typed visit number gets the _same_ keyed surrogate as the matching PID-3 entry rather than being republished in the clear beside it. `LIMITED_DATA_SET_DIRECT_IDENTIFIERS` and `isRetainableCategory()` are exported so the rule is inspectable: exactly two of the eighteen categories are retainable.

  **A policy carrying the reserved `safe-harbor` label may not retain at all**, whatever the options bag says. That is a fatal `DEID_POLICY_INVALID`, the retention analogue of the guard that stops a date-shifting policy wearing the same label, and it closes the hand-built-options route no profile-level check can see.

  **Anything still retained is now recorded.** A kept locus emits a manifest entry with disposition `retained`, transform `retain`, and code `DEID_RESIDUAL_RETAINED`, so it reaches the Expert-Determination support report's residual inventory rather than being invisible in both artifacts. `DeidManifestEntry["disposition"]` and `ReportDisposition` gain `"retained"`, `DispositionSummary` gains a `retained` count, and each inventory row now carries its `transform` so a kept year is distinguishable from a kept full-precision timestamp.

  **`defineDeidProfile()`'s widen-never-narrow contract now covers retention, and it reads the opposite way round from a transform override:** dropping a retained class removes more and is allowed; adding one keeps more and is a fatal `DEID_PROFILE_INVALID`. It is a subset test, not a rank comparison.

  **Corrected claims.** The published limitations page claimed that loci absent from the parser models fail closed, which read as the opposite of the truth for a retained segment; that claim is deleted. In its place the page states the true class: every field of a retained segment that the carve-out does not name is still passed through and recorded nowhere, still including full-precision timestamps in EVN, PV2, PR1, RXA, RXD, FT1, TXA and SPM and the provider names in PV1-7/8 and OBR-16. The carve-out narrows that class; it does not close it. Note also that the retention classes are read by the HL7 v2 adapter only: passing a retention set to the other five adapters changes nothing there.

- 49eaefb: The `safe-harbor` label now covers every identifier it acts on, not just the dates. A keyed surrogate of a medical record, health plan beneficiary or account number is **derived from information about the individual**, so 45 CFR 164.514(c)(1) does not permit it as a retained code and the (R) catch-all exception does not reach it. It is an Expert-Determination technique that was wearing a Safe Harbor label. The library already made exactly this argument once, for dates; it now makes it for every transform whose output is computed from the value it replaces.

  **The label contract is now a (category, transform) classification, not a single test.** A policy claiming the `safe-harbor` label is refused with a typed `DEID_POLICY_INVALID` fatal naming the offending category and the offending transform, at mint time and at the point of use alike. `pseudonymize`, `hash` and `date-shift` are refused on all 18 categories. `generalize` is permitted on (B) geographic subdivisions and (C) dates and ages over 89 - the two sub-paragraphs that state a permitted coarsening rather than naming an identifier - and refused on the other sixteen. `redact` and `block` withhold the value and are always permitted, and `byo-redact` and `retain` fall closed to a block from the per-category map, so they are permitted too. An assignment that is not one of the eight published transform names is refused rather than assumed safe: a pair whose derivation cannot be established is never permitted. The label is matched by exact equality, so a policy named `Safe-Harbor` is a different policy the guard does not reach, and a policy that does not claim the label keeps its keyed surrogate - nothing is ever silently strengthened, renamed or downgraded behind the caller's back.

  **The label is claimed on two surfaces, and both are guarded.** A policy claims it by name; a profile claims it by declaring the `safe-harbor` standard. The second is enforced where a profile becomes engine options and where it is used as a derivation base, before any locus is transformed, because the engine downstream sees only the policy. Where a derived profile would draw both that refusal and the reserved-standard-name refusal on one call, the derive-time `DEID_PROFILE_INVALID` comes first: a profile that is refused never mints a policy to label.

  **The built-in Safe Harbor default moves from a surrogate to a removal.** `SAFE_HARBOR_POLICY` now assigns `redact` to the medical record, health plan beneficiary and account number categories. Every consumer of the built-in profile sees this: those loci now carry the `redact` transform, the `removed` disposition and the `DEID_CATEGORY_REMOVED` code where they previously carried a keyed surrogate. It also means the Safe Harbor profile now uses **no keyed transform at all**, so a pass over a document carrying those identifiers no longer asks for a key and no longer fails with `DEID_NO_KEY` on account of them. Removal is strictly stronger than pseudonymization on the leak axis; the cross-format leak and over-scrub corpus is unchanged and green.

  **Consistent keyed surrogates stay available, behind a preset that does not claim Safe Harbor.** `LIMITED_DATA_SET_PROFILE` now names those three categories explicitly rather than inheriting them, so it still emits a consistent keyed surrogate for each and cross-document linkage is not lost. It does not carry the `safe-harbor` label, does not declare the `safe-harbor` standard, and says in its own description that it is neither Safe Harbor nor a certified de-identification. Its assignment for the other fourteen categories is unchanged. No new export ships with this change apart from the report type below.

  **A keyed surrogate is now visible in the artifacts an expert reads.** Every manifest entry carries one additive, value-free boolean field, `reidentificationCode`, true exactly where the pass emitted a keyed surrogate (`pseudonymize`, `hash` or `date-shift`) and false everywhere else. It is additive by construction: no existing field, disposition or disposition code changes its value at any locus, so `DEID_CATEGORY_PSEUDONYMIZED`, `DEID_CATEGORY_HASHED` and `DEID_CATEGORY_DATE_SHIFTED` keep their present meaning and a consumer branching on one is unaffected. The Expert-Determination support report gains a sibling inventory built from that flag, `keyedSurrogateResiduals` (type `KeyedSurrogateResidual`), carrying the locus, the category, the count and the transform, plus a section of its own in the human-readable rendering. Keyed surrogates deliberately do **not** join the retained-quasi-identifier inventory: a retained quasi-identifier is a piece of the original value that survived, while a keyed surrogate is a computed replacement that carries no plaintext but preserves linkage, and a determiner reasons about the two very differently. Every existing report field keeps its meaning, membership and counts, except where the changed default above moves a disposition roll-up or per-category count at one of those three loci.

  **Corrected claims.** The Safe Harbor profile's own description, the README, and the published guides for HL7 v2, C-CDA, FHIR, X12, NCPDP, the overview, the longitudinal guide, the quickstart, the limitations page and the troubleshooting page no longer say the built-in profile pseudonymizes those three categories, and no longer imply a Safe Harbor pass needs a key. The manifest's published shape now documents the re-identification flag wherever it is described, and both residual inventories are described alongside what distinguishes them.

## 0.0.9

### Patch Changes

- c85da36: The README lockup now links to cosyte.com (`ASSETS`).

  The `<picture>` block above the H1 is wrapped in an anchor to https://cosyte.com, per the founder
  requirement of 2026-08-06. Nothing inside the block moved: the `<source>`, the `<img>`, the alt text
  and both tile URLs are byte-identical.

  What the anchor does was measured on both surfaces by `fhir`, not assumed, because fourteen READMEs
  carry this shape. On GitHub the anchor works and the colour-scheme switch keeps working, because the
  `<img>` stays a direct child of `<picture>`, which is the condition the HTML spec puts on `<source>`
  applying at all. On an npm package page the anchor is lost: npm wraps a README image in its own
  anchor to the image file, a nested anchor is not representable, so the parser closes ours early and
  the image ends up linked to the image file rather than to cosyte.com. Shipped anyway by founder
  decision of 2026-08-07: on npm that is no worse than the unlinked lockup it replaces, and GitHub is
  where these READMEs are read.

- 1a37df5: The changelog shipped inside every tarball no longer describes its own contents as unreleased.
  `CHANGELOG.md` is listed in `package.json`'s `files`, and its preamble promised that a first
  pre-alpha release would ship the public API surface set out beneath it, in a package that had
  already shipped that surface several versions earlier.

  Releases now write the changelog themselves. `.changeset/config.json` set `"changelog": false` for
  the whole of this package's published history, so no release ever wrote a version heading into the
  file; it was maintained by hand under a single `[Unreleased]` heading that nothing ever rolled over.
  It now names the default generator, so each release writes its own version heading and its own
  entries, newest first, and a changeset summary is the entry a reader sees. Correcting the sentence
  by hand was declined deliberately: that leaves the mechanism which wrote it, and it drifts again at
  the next release.

  The hand-written history is preserved verbatim beneath a `Released before this file was generated`
  divider. Only the scaffolding for the workflow that no longer runs was dropped: the `[Unreleased]`
  heading, its link definition at the foot of the file, and one empty section stub. No entry was
  reworded, re-sorted or removed, and no version number was written into the file by hand.

  No runtime code, public export, `DEID_*` code, policy, profile, manifest disposition or transformed
  value changes.

  What the new configuration depends on is pinned by tests that run the real `changeset version`
  inside throwaway git repositories rather than against a string fixture. Exactly one line may sit
  above generated output, because Changesets prepends a release by replacing the first newline, so the
  asserted rule is that nothing but the H1 precedes the first heading, checked against a released
  document as well as against this one. Version headings are compared whole, because `## 0.0.1` is a
  substring of `## 0.0.10` and this package has already published past that pair. The release's
  Prettier pass is left on, derived from this repository having no `.prettierignore` and a format
  check that covers root markdown, with both arms measured: with the pass on the archived history
  comes through byte identical and the released document passes that check; with it off the
  generator's raw output is not canonical here. That value is not portable between packages and was
  not copied from one.

- 53faa00: The Expert-Determination support report reads more plainly, and one of its statements is now harder
  to misread. `EXPERT_DETERMINATION_DISCLAIMER` is the prominent non-certification text: it is a
  public export, the report's `disclaimer` field, and what leads the rendered document under its
  title. Its wording changed, and the sentence disclaiming what this library can see now names its
  own scope outright rather than leaning on a dash to carry it, so the clause cannot be read as
  covering only the last item of the list it follows. It still emits no risk score and still reaches
  no conclusion.

  Five further rendered positions changed wording. A Safe Harbor category the pass did not act on
  prints `none` in the Transforms column; each retained quasi-identifier prints its locus and its
  category separated by a colon; and the disposition line, the residual-elements sentence and the
  quasi-identifier statistics heading are reworded. The first two previously carried a bare
  punctuation mark, which a reader could take either as "no transform was applied here" or as a
  rendering artefact, and a value-free audit report is the last place that ambiguity belongs.

  Three other strings a running program can observe move with them: the de-identification method text
  written into DICOM `(0012,0063)`, the description carried on the limited data set profile, and the
  message on the error raised when a profile override would weaken a category. The tag written to,
  that profile's transform set and the `DEID_PROFILE_INVALID` code accompanying the error are all
  unchanged.

  Editorial punctuation is brought into line with the house style across every published surface: the
  npm description, `README.md`, the guides, and the JSDoc that compiles into the shipped declaration
  files. Where a heading was reworded its anchor moves with it, so a link saved into one of these
  documents from outside the package may need updating; no link inside the package was broken by the
  change, though three in `limitations.md` were already dangling and remain so.
  Two rows of the HL7 v2 and C-CDA locus tables that record a retained, never-swept region now read
  `n/a` in the Loci column, which is what the mark they replaced meant. Those regions are documented
  in the same guides as still carrying dates, identifiers and provider names that the pass does not
  touch.

  No public export is added, renamed or removed, and no policy, no profile transform set, no warning
  or disposition code, no locus string and no transformed value changes. Every adapter removes,
  generalizes, pseudonymizes, shifts and blocks exactly what it did before, at the same loci,
  recording the same codes.

## Released before this file was generated

Every release section above this heading is written by
[Changesets](https://github.com/changesets/changesets) from the changesets in `.changeset/`, newest
release first. The release writes its own version heading and its own entries, so nothing above this
line is maintained by hand: a change is recorded by adding a changeset, and that changeset's summary
is the entry a reader sees here.

Everything below this heading was maintained by hand. It sat under a single `[Unreleased]` heading
that no release ever rolled over, under a preamble promising that a first pre-alpha release would
ship the public API surface listed beneath it. That surface had already shipped, several versions
earlier, inside this same file: `CHANGELOG.md` is in `package.json`'s `files`, so every installed
copy of this package carried a changelog describing its own contents as unreleased. The entries are
left exactly as they were written rather than re-sorted into version sections, because the file
never recorded which release each one went out in, and this is the text installed copies already
have on disk. Only the scaffolding for the hand-written workflow was dropped: the `[Unreleased]`
heading itself, its link definition at the foot of the file, and the one empty section stub that
existed to receive the next hand-written entry. No entry was reworded, re-sorted or removed.

The entries below follow [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); this package
versions on the cosyte `0.0.x` ladder, which is [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
held at `0.0.x` until first alpha.

### Added

- **A brand image at the top of `README.md`.** The page opens with the Cosyte lockup, served as a
  `<picture>` with a light and a dark source so it follows the reader's theme, and carrying alt text
  that describes the mark for anyone reading with images off or a screen reader on. The block is
  copied byte for byte from the `hl7` README, which is the reference the suite mirrors, so every repo
  carrying it stays one string rather than drifting into hand-typed variants. Nothing else on the
  page moved: the title, the honesty line and every code sample are unchanged, and no API, `DEID_*`
  code, policy, manifest disposition or transformed value differs.
- **DEID-10 — release hardening (roadmap §Phase 10): policy profiles, a non-vacuous leak/over-scrub
  corpus + pipeline fuzz, a publish dry-run, and the honesty docs.** The final roadmap phase; the six
  format adapters, the longitudinal layer, the free-text BYO interface, and the ED report are unchanged.
  - **Policy profiles.** `SAFE_HARBOR_PROFILE` (the fail-closed default) and `LIMITED_DATA_SET_PROFILE`
    (a longitudinal research preset that **date-shifts** dates instead of generalizing — deliberately
    **less** protective, so it is **not** labelled `safe-harbor`, **requires** a keyed per-patient
    context, and is **not** a certified de-identification nor, on its own, a HIPAA §164.514(e) Limited
    Data Set). `defineDeidProfile()` derives a per-site profile under a fail-closed **widen-never-narrow**
    contract — a category may only move to an equal-or-**stronger** transform; a weakening override is a
    fatal `DEID_PROFILE_INVALID`. `profileOptions()` composes a profile into adapter `DeidOptions`. New
    public surface: `SAFE_HARBOR_PROFILE`, `LIMITED_DATA_SET_PROFILE`, `defineDeidProfile`,
    `profileOptions`, and the types `DeidProfile`, `DeidProfileSpec`, `DeidStandard`.
  - **Consolidated leak/over-scrub corpus + pipeline fuzz, gating CI (`test/corpus/`).** One suite runs
    the zero-leak and clinical-survivor gates across **all six** formats, proven **non-vacuous** two
    ways: every sentinel is asserted present in the _original_ wire (pre-condition), and a sentinel
    re-injected into a de-identified wire is _caught_ by the same sweep (tamper). Adds a pipeline fuzz —
    truncated fixtures never leak a full seeded sentinel; arbitrary byte-flips always terminate with a
    string or a bounded rejection (never a hang/OOM).
  - **Publish dry-run / release-shape smoke (`pnpm smoke`).** Loads **every** published subpath
    (`.`/`hl7`/`ccda`/`fhir`/`x12`/`ncpdp`/`dicom`) from the built `dist/` in **both** ESM and CJS,
    verifies each headline export, and asserts no HL7 leak. Runs after `build`, alongside `attw`, on the
    local verify ladder. (This line claimed it was a **CI gate**; it was not wired into any CI job
    until the entry under Security below. Corrected here rather than left to be made true later,
    because it has never been released and the claim was never DEID-10's to make.)
  - **The tsup shared-core chunk fix (`splitting: true`).** Each built subpath previously inlined its own
    copy of the core, so a `DeidContext` created via the root entry and used with a per-format
    `deidentify*` resolved to a _different_ module-private `WeakMap` registry → a fail-closed
    `DEID_NO_KEY` throw (it never leaked, but broke the documented "one context, any subpath" DX).
    Splitting emits the core (context, transforms, engine, manifest) as **one** shared chunk imported by
    every entry, so a single `DeidContext` registry is shared across all seven subpaths in ESM and CJS.
  - **Two date-shift fixes.** (1) ISO-datetime shifting is now **timezone-independent**: only the
    calendar-date portion is shifted (UTC math) and the time-of-day + zone travel through verbatim, so
    the same input yields the same output on every host regardless of `TZ` (the old path parsed a
    zoneless datetime as _local_ time and re-emitted UTC). (2) A `maxShiftDays` that floors to **0** now
    **fails closed** with the new fatal `DEID_CONTEXT_INVALID` — a zero-bound shift pins every offset to
    0, silently emitting the original real dates (a no-op shift is a leak).
  - **Honesty docs.** A new `docs-content/limitations.md` (the Known Limitations / honesty page) leads
    with _transforms per policy, never certifies; Safe Harbor implemented, Expert Determination supported
    not rendered; structured core only, free text block-by-default; DICOM metadata-only, pixel hazard
    flagged; NCPDP SCRIPT deferred; the ED report makes no determination; the LDS profile is not
    certified_ — wired into the docs sidebar.
  - **Fatal codes (additions-only):** `DEID_CONTEXT_INVALID`, `DEID_PROFILE_INVALID`. The stable code
    stability snapshot is updated deliberately.
  - **Founder-gated tail:** the actual `npm publish` and the public-repo flip (`PUB-FLIP`) remain the two
    standing human stops — this phase proves the package is release-shaped (dry-run only), it does not
    publish or flip.

- **DEID-9 — Expert-Determination _support_ report (never certification).** A new value-free reporting
  layer over the manifest every adapter emits (roadmap §Phase 9). `buildExpertDeterminationSupportReport`
  structures one manifest (or a corpus of manifests) into the facts a statistician reasons about for a
  HIPAA **Expert Determination** (45 CFR §164.514(b)(1)) — and the library **renders none**.
  - **Per-locus disposition, category coverage, retained-quasi-identifier inventory.** The report carries
    every acted-on locus (aggregated), coverage across **all 18** Safe Harbor categories in regulatory
    order (A→R, acted-on or not), a disposition roll-up, and — the residual an expert cares about most —
    the **retained-quasi-identifier inventory**: the coarse identifying residuals the pass recorded as
    `DEID_RESIDUAL_RETAINED` (year-only dates, safe 3-digit ZIP prefixes, exact ages ≤ 89), the
    §164.514(b)(2)(ii) actual-knowledge considerations.
  - **The hard boundary: `deid` makes NO determination.** The report **never** asserts the output "is
    de-identified", **never** computes or fabricates a re-identification **risk score**, and reaches no
    conclusion. `determination` is always `null`; `EXPERT_DETERMINATION_DISCLAIMER` leads. Over-claiming
    here would be a real compliance harm — the certification is the qualified expert's, always.
  - **Optional k-anonymity indicator — caller-supplied, descriptive only.** When the consumer supplies
    equivalence-class sizes (they hold the quasi-identifier values; the library has none), the report
    echoes the distinct-combination count, total records, sample-uniques, and the smallest
    equivalence-class size (the k-anonymity **indicator**) — stamped a descriptive input, **not** a risk
    score, **not** a determination, **not** a threshold the library evaluates. Absent when not supplied:
    the library never invents a number from the manifest alone.
  - **Value-free + deterministic + human-readable.** Like the manifest it summarizes, the report carries
    loci / categories / dispositions / counts, **never a PHI value**; it is deterministic and never
    mutates its input. `formatExpertDeterminationSupportReport` renders the same facts as Markdown for a
    statistician. New public surface: `buildExpertDeterminationSupportReport`,
    `formatExpertDeterminationSupportReport`, `EXPERT_DETERMINATION_DISCLAIMER`, and the types
    `ExpertDeterminationSupportReport`, `ExpertDeterminationReportOptions`, `CategoryCoverage`,
    `DispositionSummary`, `RetainedQuasiIdentifier`, `QuasiIdentifierClassInput`,
    `QuasiIdentifierStatistics`, `ReportDisposition`. `OUTPUT_LABEL` / `VERSION` moved to an internal
    `labels` module and re-exported unchanged (no consumer-visible change).

- **DEID-8 — free-text / narrative BYO redaction.** The known-hard concern, scoped honestly (roadmap
  §Phase 8). Free-text loci (HL7 `OBX-5` / `NTE`, C-CDA section `<text>`, FHIR `note` / `div`, X12 `MSG`
  / `NTE`, NCPDP free text) keep their **fail-closed default** (blocked, never emitted) and gain an
  **optional BYO redaction interface** so a consumer can redact prose in place instead of blocking it.
  - **BYO only — the library bundles no detector.** `DeidOptions.redactor` takes a consumer-supplied
    `FreeTextRedactor` (a function wrapping their regex/pattern engine or clinical-NER de-id model). The
    library ships **no** NLP model and **no** built-in regex scrub — a naive pass over clinical prose is
    a false-safety hazard — exactly the posture of the parsers' BYO profiles and terminology adapter.
  - **The fail-closed contract holds regardless of the redactor.** No redactor → block; the redactor
    throws → block; the redactor returns nothing (`null` / `undefined` / no string `text`) → block; the
    redactor returns `{ text }` → that prose is written back in place. A redactor is **never** allowed to
    leak free text through on failure.
  - **Consumer-asserted, surfaced as such.** A BYO-redacted locus is recorded with the new `byo-redact`
    transform and the new **additions-only** disposition code `DEID_FREETEXT_CONSUMER_REDACTED`. The
    engine does **not** re-scan the returned prose for residual PHI, and "no findings" from a BYO redactor
    is **not** an attestation — completeness is the consumer's responsibility (Expert-Determination
    territory). New types: `FreeTextRedactor`, `FreeTextRedactionRequest`, `FreeTextRedactionResult`.
  - **Structural guarantees unchanged.** The redactor handles the free _prose_ only. The structural PHI
    removal the six adapters perform and the clinical over-scrub guard are untouched; the manifest stays
    **value-free** on the redacted path (no input value, no redacted output, ever in the audit). The
    redactor flows through every text-format adapter (`hl7` / `ccda` / `fhir` / `x12` / `ncpdp`) via
    `DeidOptions`; DICOM's delegated PS3.15 metadata path is unaffected.

- **DEID-7 — the longitudinal layer: cross-document consistency + the key contract.** A format-agnostic
  layer over the six shipped adapters that keeps a longitudinal record **linkable** after de-identification.
  - **The corpus registry (`createDeidRegistry` / `DeidRegistry`).** `registry.forPatient(patientKey)`
    returns a memoized, deterministically-scoped `DeidContext`, so the same patient's dates shift by the
    **same offset** — intervals preserved exactly — across every document and every run.
    `registry.pseudonym(id)` and `registry.remapUid(uid)` give corpus-wide **consistent** surrogates so
    the same identifier / UID links everywhere, while distinct inputs never collide (keyed-HMAC
    collision-resistance). The registry holds the consumer's key in a module-private `WeakMap` and
    **redacts itself through every stringify channel** — the key and the per-patient offset never appear
    in an output, a manifest, or an error.
  - **The key contract, formalized.** The consumer supplies the HMAC key (and an optional distinct
    date-shift seed). There is **no weak default** — an absent/empty key is a fatal `DEID_NO_KEY`, never a
    silent fallback that would produce a re-identifiable surrogate. **Key rotation is intentional linkage
    breakage:** a new key deterministically produces different offsets and pseudonyms, so a corpus
    de-identified under a rotated key no longer links to records made under the old key. The library holds
    **no persistent key store** — key custody and lifetime are the consumer's.
  - **The label contract (`DEID_POLICY_INVALID`).** A policy that applies the interval-preserving
    `date-shift` transform may **not** carry the reserved `safe-harbor` label — a shifted-but-real date is
    still a date element (§164.514(b)(2)(i)(C)), so date-shift is Expert-Determination-supporting, **not**
    Safe Harbor. Enforced both when a policy is minted (`defineDeidPolicy`) and at point of use
    (`resolvePolicy`), so a hand-built policy object cannot slip a mislabel past the engine. This is an
    **additions-only** new fatal code (per the DEID-1 contract); the six adapters' per-format leak and
    over-scrub guarantees are unchanged.

- **DEID-6 — the DICOM de-identification adapter (`@cosyte/deid/dicom`).** The one adapter that
  **delegates rather than reimplements**: `@cosyte/dicom` already ships the PS3.15 **Annex E**
  de-identification (the Basic Application Level Confidentiality Profile), so this adapter **orchestrates**
  that pass under the unified policy and **folds its value-free report into the unified manifest** — it
  never re-does Annex E. `@cosyte/dicom` is an **optional peer dep** (vendored `pnpm pack` tarball at a
  pinned commit pre PUB-FLIP), consumed only from this subpath, so the core stays third-party-dep-free.
  - **API.** `deidentifyDicom(dataset, { policy?, uidMap?, uidRoot? })` returns the fresh de-identified
    `Dataset`, the value-free manifest, the warnings, and the honest `metadataOnly: true` stance; the
    convenience `deidentifyDicomBuffer(bytes, …)` parses → de-identifies → re-serializes in one call. No
    key context is needed (Annex E dummying and content-derived UID remapping do not consume the
    pseudonymization key).
  - **What it does (the full Basic Profile, fail-closed default).** Patient Name/ID/Birth Date, Other
    Patient IDs, institution, referring/performing physicians, dates, accession and device identifiers
    **removed**; **Study/Series/SOP Instance UIDs consistently remapped** (`U`) so study/series/image
    relationships survive; **private tags removed** (kept only when a known-safe retain list names them —
    empty by default); Modality, image geometry, coded technique and **pixel bytes retained untouched**
    (the over-scrub guard); `Patient Identity Removed = YES` + a policy-named De-identification Method
    inserted. The input dataset is never mutated.
  - **The burned-in-pixel hazard — flagged, never cleaned.** This is a **metadata-only** de-identifier:
    it cannot inspect or clean pixels, so recognizable text **burned into the image** (Safe Harbor
    category Q) is not removed. When Pixel Data may carry burned-in annotation the result sets
    `burnedInAnnotationHazard === true` and carries `DICOM_BURNED_IN_ANNOTATION_NOT_REMOVED` — such output
    is **not** safe to release on metadata alone. Pixel cleaning is a future `@cosyte/dicom-pixel`.
  - **Value-free manifest.** Each acted-on tag is folded into a `DeidManifestEntry` carrying the Safe
    Harbor category, the transform, the locus (`(gggg,eeee) Keyword`, with any sequence context path), the
    disposition and the code — **never** a decoded value. The category is a coarse audit label that **falls
    closed to (R)** for anything it cannot positively classify; the source→replacement UID map is never
    surfaced (it is a re-linking vector). Leak, over-scrub, consistent-UID, immutability and fuzz tests
    cover the boundary. **The structured-format core is now feature-complete across all six formats.**
- **DEID-5 — the X12 EDI and NCPDP Telecom de-identification adapters (`@cosyte/deid/x12`,
  `@cosyte/deid/ncpdp`).** Two structured-EDI bindings of the core: each locates PHI **structurally** in a
  parsed `@cosyte/x12` / `@cosyte/ncpdp` model (never by regex over the bytes) and returns the
  de-identified byte stream plus the value-free manifest. `@cosyte/x12` and `@cosyte/ncpdp` are **optional
  peer deps**, consumed only from their own subpaths (vendored `pnpm pack` tarballs at pinned commits pre
  PUB-FLIP), so the core stays third-party-dep-free.
  - **X12 (`@cosyte/deid/x12`).** `deidentifyX12(interchange, { policy?, context? })` and the convenience
    `deidentifyX12String(raw, …)`; plus `extractX12Loci`, `applyX12`, the cited `PROVIDER_ENTITY_CODES` /
    `PATIENT_ENTITY_CODES` / `X12_UNIVERSAL_SEGMENT_RULES` / `X12_ACCOUNT_SEGMENTS` /
    `X12_RETAIN_SEGMENTS`, and the classifiers `classifyNm1Entity`, `categoryForNm1IdQualifier`,
    `classifyRefQualifier`. Across the subscriber (2000B/2010BA) and patient (2000C/2010CA) loops of
    837/835/270-271: **`NM1`** entity-classified — a subscriber / patient / dependent name (`NM1-03..07`)
    removed and its identifier (`NM1-09`) routed by the `NM1-08` qualifier (SSN removed, member id
    pseudonymized); a recognized provider / organization `NM1` **retained** (non-patient identity,
    mirroring the HL7 adapter's provider retention); an **unknown entity code fails closed**. `N3`/`N4`
    street + city removed, ZIP → safe 3-digit, state retained; `DMG-02` DOB → year; `PER` name + telecom
    removed; `DTP-03`/`DTM-02` dates → year; **`REF`** qualifier-classified (patient / member / subscriber
    / group / medical-record identifier removed or pseudonymized; recognized administrative / provider
    reference retained — including `REF*1H` CHAMPUS/TRICARE beneficiary ids reclassified as the
    individual's PHI; **unknown REF qualifier fails closed** — the "unusual REF qualifier" category (R)
    frontier); a geographic `N3`/`N4` segment also **fails closed on any unmapped element** (a `N4-06`
    location identifier is blocked; only state + country are retained); `SBR-03` insured group/policy
    number **pseudonymized** and `SBR-04` group name **removed** (the same health-plan-beneficiary
    identifier `REF*1L`/`REF*6P` carry — previously retained wholesale); `N1` party identification
    **entity-classified** like `NM1` (recognized payer/provider org retained; a patient-side or unknown
    party's name + id scrubbed / blocked); `CLM-01`/`CLP-01` patient account number pseudonymized. The
    `@cosyte/x12` serializer is
    byte-faithful, so a segment the map does not touch keeps its **verbatim** raw — diagnosis / procedure /
    revenue codes, monetary amounts, and quantities survive the over-scrub test byte-identical.
    **Free-form message text fails closed:** `MSG-01`, `III-04`, `K3-01`, and `NTE-02` are blocked (their
    coded siblings retained) — the X12 analogue of the HL7 `OBX-5`/`NTE` and NCPDP `FY`/`F4`/`FQ` blocks.
  - **NCPDP (`@cosyte/deid/ncpdp`).** `deidentifyTelecom(tx, …)` / `deidentifyTelecomString(raw, …)`; plus
    `extractTelecomLoci`, `applyTelecom`, the cited `TELECOM_LOCUS_MAP` / `TELECOM_FREE_TEXT_FIELDS` /
    `TELECOM_RETAIN_SEGMENTS`. Telecom vD.0: Patient (`01`) name / phone removed, street / city removed,
    ZIP → 3-digit, DOB → year, patient id pseudonymized; Insurance (`04`) cardholder id / group id
    pseudonymized, cardholder name removed; Prescriber (`03`) id removed (the roadmap scopes prescriber
    identifiers for NCPDP — a deliberate asymmetry with the X12 provider-retention stance); Coordination of
    Benefits (`05`) other-payer cardholder / group ids pseudonymized, other-payer date → year; header Date
    of Service → year. Fail closed inside a PHI segment too: a free-text field (`544-FY` DUR, `504-F4`
    message, `526-FQ` additional message information), an **unmapped field in a Patient / Prescriber /
    Insurance / COB segment** (a `350-HN` patient e-mail, a `359-2A` Medigap id — anything not on the
    explicit per-segment non-identifier retain list), and any unknown segment are all **blocked**; the
    clinical / financial segments (NDC, quantities, days-supply, pricing, DUR codes) and the recognized
    non-identifier fields (gender, state, `335-2C` pregnancy indicator, person code, other-payer amounts)
    are retained.
  - **NCPDP SCRIPT is deferred** (a documented non-goal of this phase): `@cosyte/ncpdp`'s SCRIPT surface
    cannot be de-identified faithfully through its public API — `serializeScript` emits only the modeled
    fields (a round-trip drops unmodeled XML) and the SCRIPT `Patient` model has no address / phone /
    patient-id field, so a partial pass would silently drop content and leave unmodeled identifiers
    unhandled, a false-safety hazard the fail-closed posture forbids.
  - **PHI-scan gate extended** with structured X12 (`scanX12Structured`) and NCPDP Telecom
    (`scanTelecomStructured`) detectors and their positive tests, plus the synthetic X12 / NCPDP token
    declarations in `scripts/phi-allow-list.txt`. Both headline gates pass on all-synthetic fixtures — the
    **leak test** (zero seeded-sentinel survivors) and the **over-scrub test** (every clinical / financial
    value byte-identical). `verify.sh deid` green (typecheck, lint, format, phi-scan, coverage per-dir ≥90
    incl. the new `x12/` + `ncpdp/` dirs, build, attw); the `conformance-refuter` gate returned NOT
    REFUTED.
- **DEID-4 — the FHIR R4 de-identification adapter (`@cosyte/deid/fhir`).** The FHIR binding of the core:
  it locates PHI **structurally** in a parsed `@cosyte/fhir` resource (never by regex over the JSON) and
  returns a transformed resource model plus the value-free manifest.
  - `deidentifyFhir(resource, { policy?, context? })` and the convenience `deidentifyFhirJson(json, …)` —
    the top-level entries; plus `extractFhirLoci`, `applyFhir`, the cited `PERSON_RESOURCE_TYPES`,
    `FHIR_DEMOGRAPHIC_ELEMENTS`, `RECOGNIZED_PERSON_ELEMENTS`, `categoryForIdentifierSystem` (identifier
    `system` → Safe Harbor category), and `isFhirDateValue` (the date/over-scrub knife-edge).
  - **Role-split locus map.** FHIR is a graph of typed resources, so the map splits by role. **Person
    resources** — `Patient` / `RelatedPerson` / `Practitioner` / `Person` (+ the nested `Patient.contact`
    relative — Safe Harbor removes relatives'/employers'/household members' identifiers): `name` /
    `telecom` / `photo` removed; `address` → safe 3-digit ZIP (`000` for restricted prefixes), finer
    geography dropped; `birthDate` and every date → year. **Universal vectors on every resource:**
    `identifier` pseudonymized by `system` (keyed HMAC; a US-SSN system removed, `system` retained);
    PHI-bearing dates → year; narrative `text.div` blocked at any depth; `extension` / `modifierExtension`
    values blocked; a `Reference.display` person label blocked (a `Coding.display` coded term retained —
    the two told apart structurally). **Contained resources and `Bundle` entries** are walked, re-deriving
    each resource's role at its own `resourceType`.
  - **Fail closed** on the frontier: a bare unrecognized string at a person resource top level is blocked
    (an open-ended allow-list can never satisfy category (R)); a `display` that is **not** on a `Coding`
    (identified positively by a `code`/`system` sibling) is a Reference person-label and is blocked —
    including a **display-only** (`{ display }`) or type+display reference that names no target;
    every extension value — a complex `valueAddress` / `valueHumanName` / `valueIdentifier`, a nested
    extension, or a primitive-level `_`-sibling extension (the applier strips these) — is dropped; and
    **free-text prose** (`note` Annotations, `contentString`, an uncoded `valueString`) is blocked, the
    FHIR analogue of the HL7 adapter's OBX-5-`ST` / NTE fail-closed default. Clinical resources
    (`Observation` structured values, codes, units, statuses, reference ranges) are **retained untouched**
    (the over-scrub guard), and reference **wiring** (`Reference.reference` pointers) is preserved so
    linkage survives.
  - `@cosyte/fhir` is an **optional peer dependency** consumed only from the `/fhir` subpath (vendored as a
    packed tarball for dev/test, matching the `mllp`→`hl7` pattern). The adapter reaches FHIR data only
    through `@cosyte/fhir`'s exported model and `parseResource`/`serializeResource` codec — never a direct
    third-party import — and rebuilds the immutable model into a fresh tree (the input is never mutated),
    so `@cosyte/deid` declares no third-party runtime dependency of its own.
  - Accuracy gates as tests: the **leak test** (zero surviving sentinels across person resources, the
    universal vectors, the nested `contact`, extensions, and a contained resource) and the **over-scrub
    test** (clinical values / codes / units / statuses and reference wiring survive), plus a fail-safe
    property (arbitrary synthetic tokens never leak into the output or the manifest).
  - **Known limitations:** extension values are block-only (no profile-aware retention yet); reference
    wiring and resource logical `id`s are preserved structurally (coordinated cross-corpus id
    pseudonymization is a later phase); free-text **prose** loci fail closed, but a semantic (NLP)
    narrative scrub, `contentAttachment` binary content, and person names embedded in non-person
    resources (`Organization.contact.name`, `Location.address`) remain out of scope.

- **DEID-3 — the C-CDA de-identification adapter (`@cosyte/deid/ccda`).** The C-CDA binding of the core:
  it locates PHI **structurally** in a parsed `@cosyte/ccda` document (never by regex over the XML) and
  returns a transformed `CcdaDocument` plus the value-free manifest.
  - `deidentifyCcda(doc, { policy?, context? })` — the top-level entry; plus `extractCcdaLoci`,
    `applyCcda`, the cited `CCDA_LOCUS_MAP`, `isRetainedCcdaElement`, `CCDA_ENVELOPE_ELEMENTS`, and
    `categoryForIdRoot` (id `root` OID → Safe Harbor category).
  - **Structured locus map** over the CDA **header participations** — `recordTarget/patientRole` (+ nested
    `guardian`) and `author` / `dataEnterer` / `informant` / `authenticator` / `legalAuthenticator` /
    `participant` / `custodian` / `documentationOf` / `componentOf` (relatives / providers / contacts —
    Safe Harbor removes relatives'/employers'/household members' identifiers): person `name`/`telecom`
    removed; person-role `id` pseudonymized (SSN-rooted id removed, assigning `root` retained); `addr` →
    safe 3-digit ZIP (`000` for restricted prefixes); `birthTime` and participation/encounter dates →
    year. Dosing-period `effectiveTime` (`PIVL_TS`/`EIVL_TS`) is never treated as a date.
  - **Fail closed** everywhere else via a **positive allow-list**: a recognized coded/structural element
    (`CCDA_CODED_ELEMENTS`) is retained but still **descended into** (so a `<name>`/free text nested under
    a coded element cannot ride through), and any stray direct character text on such an element is
    blocked; every value-bearing element that is neither mapped PHI nor on the allow-list blocks (an
    open-ended `endsWith("Code")` would have leaked an unknown vendor `*Code`). Section narrative `<text>`
    at any depth (section- and entry-level) and the unstructured `nonXMLBody` block; foreign / `sdtc`
    elements block. The document `id`/`code`/`title` envelope is retained (like HL7's MSH), and the
    clinical `structuredBody` entries are **retained untouched** (the over-scrub guard) — a body `<name>`
    is a drug/material name, never a person.
  - `@cosyte/ccda` is an **optional peer dependency** consumed only from the `/ccda` subpath (vendored as a
    packed tarball for dev/test, matching the `mllp`→`hl7` pattern). The adapter reaches the CDA DOM only
    through `@cosyte/ccda`'s XXE-hardened `parseSecureXml` and re-serializes the node the parser hands
    back — it never imports the XML substrate (`@xmldom/xmldom`, the parser's own ratified dependency)
    directly, so `@cosyte/deid` declares no third-party runtime dependency of its own.
  - Accuracy gates as tests: the **leak test** (zero surviving sentinels across the header participations
    and the section narrative, including adversarial `sdtc`/vendor placements) and the **over-scrub test**
    (coded clinical values, units, statuses, drug name, and dosing period byte-identical), plus a
    fail-safe property (arbitrary synthetic tokens never leak into the output or the manifest).
  - The `phi-scan` gate gains **C-CDA structured, header-element detection** — every header person-name /
    address element and `birthTime` is checked against the synthetic allow-list, scoped to the header so a
    clinical-body drug `<name>` is not a false positive.
  - **Known limitations:** narrative is block-only (no NLP scrub yet); within the retained clinical body,
    entry service dates, entry ids, in-entry performer names, and family-history relative demographics are
    a deferred later phase (mirroring the HL7 adapter's retained-clinical-segment boundary).

- **DEID-2 — the HL7 v2 de-identification adapter (`@cosyte/deid/hl7`).** The first end-to-end format
  binding of the core: it locates PHI **structurally** in the parsed `@cosyte/hl7` model (never by regex
  over raw bytes) and returns a transformed `Hl7Message` plus the value-free manifest.
  - `deidentifyHl7(msg, { policy?, context? })` — the top-level entry; plus `extractHl7Loci`, `applyHl7`,
    the cited `HL7_LOCUS_MAP`, and `categoryForIdentifierType` (CX-5 → Safe Harbor category).
  - **Structured locus map** over **PID** (patient) and **NK1 / GT1 / IN1 / IN2** (relatives / guarantor
    / insured — Safe Harbor removes relatives'/employers'/household members' identifiers, not only the
    patient's): names/phone/SSN/licence removed; MRN/account/beneficiary pseudonymized (keyed HMAC, the
    assigning authority retained); DOB → year; address → safe 3-digit ZIP (`000` for restricted
    prefixes); PID-3 identifiers routed by CX-5 type code (SS/MR/AN/MA…).
  - **Fail closed** via an explicit clinical/administrative retain-list: a recognized segment is passed
    through only if it is retained, so a _known_ patient-identity segment absent from the map (**MRG**
    prior name + MRN on a merge, **FAM**, **ACC**, **PEO**, **PDA**) is blocked, as are Z-segments /
    structure unknown to the parser. **OBX-5** is retained only when OBX-2 types it structured (numeric /
    coded / date); narrative (`TX`/`FT`), ambiguous String (`ST`), and empty/unknown OBX-2 block, as does
    **NTE-3**. Clinical values, units, codes, and statuses are **retained untouched** (the over-scrub
    guard).
  - `@cosyte/hl7` is an **optional peer dependency** consumed only from the `/hl7` subpath (vendored as a
    packed tarball for dev/test, matching the `mllp`→`hl7` pattern); the core stays third-party-dep-free.
  - Accuracy gates as tests: the **leak test** (zero surviving sentinels across all mapped loci +
    adversarial placements) and the **over-scrub test** (clinical values byte-identical), plus a
    fail-safe property (arbitrary messages never throw a non-fatal, never leak, never mutate the input).
  - The `phi-scan` gate gains **HL7 v2 structured, field-level detection** — every PID/NK1/GT1/IN1/IN2
    PHI field is checked against the synthetic allow-list, so a real name/DOB/MRN cannot ride into a
    fixture unnoticed.
- **DEID-1 — the format-agnostic de-identification core.** The foundation every format plugs into,
  tested against a generic locus model (no parser wired yet):
  - **Policy engine** — `deidentify(model, { policy, context })`, the built-in `SAFE_HARBOR_POLICY`,
    and `defineDeidPolicy()` (deviate from the safe default, never forget a category).
  - **The five transforms** (`node:crypto`-backed) — `redact`; `generalizeDate` (→ year),
    `generalizeZip` (→ initial 3 digits, or `000` for the cited ≤20,000-population prefixes),
    `generalizeAge` (→ `90+` for ages over 89); deterministic per-patient `dateShift`
    (interval-preserving; the offset never leaks); keyed-HMAC-SHA-256 `pseudonymize`; keyed `keyedHash`.
    `unkeyedHash` is exported only to demonstrate the reversibility hazard and is non-conforming.
  - **The 18 HIPAA Safe Harbor categories** (`SAFE_HARBOR_CATEGORIES`, `SAFE_HARBOR_CATEGORY_META`) —
    45 CFR §164.514(b)(2)(i)(A)–(R), including the open-ended catch-all (R).
  - **The fail-closed rule** — an unrecognized structure / un-locatable identifier / uncertain field /
    free-text locus is blocked, never passed through; clinical loci are retained untouched (over-scrub
    guard).
  - **The value-free manifest** — `DeidManifestEntry` (category + transform + locus + count +
    disposition + code); never a value, never the HMAC key, never the date-shift offset.
  - **The self-redacting `DeidContext`** — the consumer's key lives in a module-private `WeakMap` and
    redacts through every stringify channel.
  - Stable code registries `FATAL_CODES` (`EMPTY_INPUT`, `DEID_NO_KEY`) and `DEID_DISPOSITION_CODES`;
    the cited `RESTRICTED_ZIP3` list (HHS 2012 guidance / 2000 Census); the `OUTPUT_LABEL`
    ("Safe-Harbor-transformed per the configured policy").
- Mandatory accuracy gates as tests: the ZIP-`000` threshold, the age-`90+` aggregation, the
  unsalted-hash-reversibility proof (keyed HMAC is not reversible without the key), date-shift interval
  preservation, and the offset/key-never-leak assertion.

### Changed

- Replaced the parser-template scaffold stubs (`parseDeid`, `WARNING_CODES`) with the de-identification
  engine surface. `@cosyte/deid` is a de-identifier, not a parser — the public API and docs reflect the
  inverted (fail-closed) reflex.

### Removed

- The archetype parser stubs `parseDeid` / `ParsedDeid` / `WARNING_CODES` and the `round-trip` property
  scaffold — not applicable to a de-identifier.

### Fixed

- **The shipped docs sidebar now conforms to the canonical IA spine, and its not conforming was
  gating `docs.cosyte.com`'s deploy build.** `docs-content/sidebars.json` declared a top-level
  category **"Limitations & Honesty"**, which is not on the spine (`Overview`, `Installation`,
  `Quickstart`, `Core Concepts`, `Guides`, `API Reference`, `Troubleshooting`). `docs`'
  IA-conformance gate grades a non-canonical top-level label `IA040`, promoted from warning to error
  under the strict default, and that gate runs inside the deploy build. Measured against the gate's
  own `lintSidebar`, not against the prose describing it: the `v0.0.7` sidebar returns one `IA040`
  error, this one returns no findings at all.
  - **What this release does and does not restore, stated precisely, because the tempting summary is
    wrong twice.** This sidebar only entered the gate's subject set when the docs consumer tier went
    live (`docs#83`, 2026-08-03); before that `deid` was `enabled: false` and was skipped outright,
    so it cannot have caused an outage that began earlier. It was first observed on 2026-08-04, once
    an unrelated out-of-memory failure in an earlier build step stopped masking the gate by killing
    the build before the gate could run. And it is **one of three strict findings across two
    packages' current releases**, the other two being on `@cosyte/cli`, so clearing this one is
    necessary and not sufficient: `@cosyte/cli` must release too before the deploy goes green.
  - **A RELABELLING, NOT A REMOVAL, AND THE DISTINCTION IS THE POINT.** The `limitations` page ships
    unchanged and in full, as the second item under **Troubleshooting**. That is where the IA standard
    explicitly puts _Known Limitations_, and this repo's `troubleshooting` page already opens with
    the heading "Troubleshooting & Known Limitations", so the two sit together under one accurate
    label. Nothing
    the package says about what it does not guarantee is softened, shortened or dropped. Deleting the
    content to satisfy a lint would have traded a navigation defect for a substantive one.
  - **Only a new release can clear it.** The gate reads the sidebar bytes out of the released
    `docs-content.tar.gz`, and releases are immutable, so `v0.0.7` carries the bad category forever
    and archived tags are left exactly as they are. The escape hatch (`DOCS_IA_LINT_STRICT=0`) was
    declined by founder decision on 2026-08-04: the gate stays intact.
  - **Top-level navigation is now** `Overview` (the `intro` doc reference) plus `Installation`,
    `Quickstart`, `Core Concepts`, `Guides` and `Troubleshooting`, in canonical order, with
    `API Reference` left to `docs`' resolver as `IA030` requires.
  - **The status banner on the `Installation` and `Overview` pages is corrected too.** Both told
    readers the package was "not yet published to npm" and that the install command was only "the
    shape it will take at first publish", on the public docs surface this very release redeploys. It
    has been on the registry for several versions. No version number is written into either page.
- **The PHI commit gate's `--staged` route now enumerates a staged RENAME, and it was blind to one.**
  `R` (rename) and `C` (copy) are returned by none of `AM`, `AMT` or `AMTU`, so with git's rename
  detection on (the default, and `diff.renames` can turn copy detection on too) `git mv` of an
  already-tracked symlink into a scan root staged as `:120000 120000 <sha> <sha> R100`, the filter
  deleted the record before any mode could be read, and the route reported a clean corpus over a
  mode-120000 entry inside a scan root. Measured on git 2.39.5. Development tooling only
  (`scripts/phi-scan.ts` is not in `files` and ships in no tarball); no runtime code, public export,
  `DEID_*` code, policy, profile, manifest disposition or transformed value changes.
  - **The gap was at PRE-COMMIT, and the all-mode sweep was the backstop.** The walk refuses that
    same worktree, so the tree was not clean everywhere; `simple-git-hooks` runs
    `pnpm phi-scan --staged`, which is the route that missed it.
  - **It was never only a MODE gap.** A rename that also SUBSTITUTES a value stages as `R052`, and
    its new content went unread the same way: measured at exit 0, while naming the destination path
    directly returned the hits.
  - **The remedy is `--no-renames`, and it costs no stride work.** With detection off git emits no
    `R` and no `C` at all: the destination arrives as an ordinary single-path `A` and the source as a
    `D` the filter already drops. So the enumeration is a SUPERSET of the previous one (EQUAL when
    git emitted no `R` and no `C`, LARGER when it did), the
    two-field record stride is untouched, and the stride becomes STRUCTURAL rather than conditional
    on the caller's configuration. Swept across `diff.renames=true|copies|false|1` with
    `diff.renameLimit=1`: zero `R`/`C` records survive any of them.
  - **The previous disclosure was WRONG and is withdrawn, not deferred again.** The scanner's own
    banner and this repo's guide both said closing this needed "the two-path record shape handled,
    which is a scope decision". It needed one flag and no record-shape work at all.
  - **Pinned, and non-vacuous.** Five cases in `test/scripts/phi-scan.test.ts`: the moved symlink,
    the rename-plus-substitution, the configuration sweep, a real `C100` copy under
    `diff.renames=copies` (a copy is a distinct enumeration shape from a rename, not a spelling of
    it), and a no-regression control proving the source path's `D` is still dropped and other staged
    files still scan. Each asserts its premise
    (that git really emits `R`, and that `AMTU` really returns nothing for it) before asserting the
    remedy, so none can pass by fixture. **4 of the 5 run red against the previous scanner**; the
    fifth is the control and is green on both by design.
- **The PHI commit gate now sweeps all of `test/` and `scripts/`, not just `test/fixtures/` and
  `src/`.** 38 tracked files under `test/` were enumerated by **neither** of the scanner's routes —
  four of them already carrying inline HL7 `PID|…` literals — so a real name, MRN, DOB, SSN or email
  pasted into a test module committed with both gates green, in the package whose whole job is
  removing identifiers. Development tooling only (`scripts/phi-scan.ts` is not in `files` and ships
  in no tarball); no runtime code, public export, `DEID_*` code, policy, profile, manifest
  disposition or transformed value changes. Counted on the tree this landed on, not inherited.
  - **This is the WIDENING half.** The symbolic-link work below narrowed what the existing scopes
    ADMIT; it did not widen the scopes, and said so accurately. Both halves were needed.
  - **One scope, shared by both routes.** They disagreed before: the walk covered `test/fixtures/`
    plus all of `src/`, `--staged` covered `test/fixtures/**` plus `src/**.ts`. A single
    `isUnderScanRoot` now answers for both, so a path is in scope for the pre-commit hook exactly
    when it is in scope for the CI sweep. A staged `src/**.json`, anything under `test/` outside
    `fixtures/`, and all of `scripts/` — including the allow-list that DECLARES identifiers
    synthetic — were read by nothing.
  - **The roots were re-derived for this repo, not ported.** `mllp` walks `test/` but excludes `.ts`
    sources from it; copying that here would have closed **none** of the 38 files, because they are
    all `.ts`. `ccda` roots at the repo root, which this tree cannot do without walking
    `node_modules/`, `dist/`, `coverage/` and six binary `vendor/*.tgz`. Still out of scope, stated
    rather than implied: `.github/`, `docs-content/`, `vendor/`, and the root-level manifests.
  - **Enumerating the files was not enough, and shipping only that would have been a false claim.**
    Every HL7 message and NCPDP transmission here lives in a `.ts` module as a single-line string
    literal, so the bytes on disk carry a backslash and an `r` rather than a carriage return, and the
    structured detectors — which split on real CR/LF and on real `0x1C`/`0x1D`/`0x1E` — saw one
    undifferentiated line and detected nothing. Each file is now also scanned as its string literals,
    decoded and joined, IN ADDITION to its raw bytes. Measured: a name, MRN and DOB in an inline
    `PID` literal are reported at `PID-5.1` / `PID-3.1` / `PID-7.1`, and were silent before.
  - **And the RECOGNISERS had to be widened with it, or three formats got the floor and nothing
    else.** Every detector must recognise the document before it checks anything, and each was
    written for a file that IS the document. A conformance gate found four shapes the widened root
    swept and every detector then declined to read; each is now covered, each red before and green
    after, and each pinned:
    - **X12 required its 106-byte `ISA` at offset 0.** A `.ts` module never begins with `ISA` — its
      first bytes are an import statement — so three files carrying inline patient-entity
      interchanges read clean while the identical wire as a fixture returned five hard hits. The
      header is now found anywhere, on a non-alphanumeric boundary with a full 106 bytes and a
      non-alphanumeric terminator at the fixed offset, **and the same element separator again at
      offset 6, because ISA01 is exactly two characters wide** — without which a prose
      `ISA-IEA envelope` earlier in the file captured `-` as the separator and took a real
      interchange below it from four hits to one, or to none. Each terminator-delimited piece is
      then read **both** per LINE — so an interchange assembled from several literals, this repo's
      own `wrap()` idiom, is not glued to the literal before it — **and rejoined**, so a segment
      broken by a hard wrap does not lose every element after the break. In addition to, never
      instead of: dropping either loses real identifiers, each measured, each pinned by a case that
      goes red when its mechanism is removed.
    - **A bare `PID|…` line with no `MSH` above it read clean**, which is the single most likely
      thing to be pasted out of a ticket. A missing or mis-shaped header now falls back to the HL7
      default delimiters and keeps scanning, guarded by requiring the segment id to be followed by
      the field separator.
    - **An INDENTED segment** — a multi-line template literal, which is what prettier produces
      inside a nested block — was invisible to a column-0 segment anchor. Indentation is stripped
      **in the source-literal view only**: doing it in the raw view as well re-opened the "source
      syntax rides along on the last field" false red that taking the literals was introduced to
      fix, reporting a declared-synthetic DOB with a backtick and a semicolon attached.
    - **A source literal spells HL7's own backslash doubled**, so `MSH-2` arrived five characters
      long and the sub-component separator was read as the backslash rather than `&`.
      None of this is a claim that arbitrary embedded text is reached, and the banner in
      `scripts/phi-scan.ts` now says so: a fragment carrying neither a `urn:hl7-org:v3` namespace nor
      NCPDP control-char framing gets the floor only, a message assembled at run time from pieces no
      literal contains is not text this scan can see, two documents with different delimiters in one
      file are read with the first one's, prose that satisfies ISA's fixed widths by accident would
      still be preferred to the real header below it, and a segment broken across two source
      **literals** is not rejoined (across two **lines** it is).
  - **Widening a recogniser is a two-sided risk, and the second side cost a gate round.** The
    per-line X12 split that made the multi-literal idiom readable also stopped reading a segment
    broken by a hard wrap — a shape the code it replaced handled, because that code removed line
    breaks before splitting. A wrapped `NM1*IL` went from three patient identifiers at base to zero,
    silently, in the de-identification package. Every widened recogniser now carries a case that goes
    RED when its mechanism is removed, verified by removing each one.
  - **Two earlier drafts of that decode were wrong, both caught here.** Decoding the whole file in
    place carried the closing quote and comma of the source line onto the last field of the last
    segment, so a declared-synthetic DOB arrived with two characters of TypeScript attached and was
    reported as undeclared; and it took the delimiters from the first MSH-shaped text anywhere in the
    file, so an `MSH-9` in prose set the field separator to `-` and the detector then found nothing.
    Taking the literals fixes both: a literal's content is the wire text and nothing else, and prose
    in a comment is not a literal.
  - **A `${identifier.path}` substitution site is a hole, not a value.** Hand-written TypeScript
    reached the structured detectors for the first time, and a template that builds a document writes
    the placeholder, not the value. The rule is the tightest one that covers it — the WHOLE value must
    be a single placeholder containing only a dotted chain of identifiers — so `${"SMITH"}`,
    `${a + "SMITH"}` and `${t.given} SMITH` are all still hits.
  - **What the widened sweep found on this tree, and what was done about it.** Every value it
    surfaced was already synthetic and is now declared token-by-token in `scripts/phi-allow-list.txt`
    — except two in the release smoke, a plausible street and city, which were replaced with
    `ZZ`-tagged sentinels rather than declared. `19800101` is deliberately NOT declared and must stay
    undeclared: it is the date four positive tests use to prove the HL7, C-CDA, X12 and NCPDP
    detectors catch a real-looking DOB, so declaring it would make those four assert nothing. The two
    fixtures carrying it moved onto a declared date.
  - **One file is bypassed, and the cost is stated rather than hidden.** `test/scripts/phi-scan.test.ts`
    is the scanner's own suite, so its positive cases are necessarily real-looking violator literals;
    a suite that could pass its own scan would be asserting nothing. The bypass runs through the
    existing `--allow-fixture` + `phi-scan-overrides.md` mechanism, which now works in the two modes
    that actually run (the CI sweep and the pre-commit hook) instead of only in explicit-path mode.
    Real PHI pasted into that one file is not caught. Nothing else under `test/` is bypassed.
  - **A bypass may not rot, and may not be quiet.** A logged path must be an existing, non-`.md`
    regular file inside a scan root or the scan refuses (exit 2) — so a renamed, deleted or mistyped
    entry reddens instead of silently subtracting nothing, a directory can never be named, and a
    `.md` (never a scan target, so bypassing one subtracts nothing) is refused too. Every bypass that
    applies is announced on stderr on every run. The override log's own parser now skips fenced code
    blocks, because its `## Format` section shows the entry shape inside a fence and a flat sweep read
    that placeholder as a logged path.
  - **A scan ROOT that is not a directory now refuses the sweep.** The root is handed to
    `existsSync`/`readdirSync` directly, is never a `Dirent`, and both follow — so replacing `src`,
    `test` or `scripts` with a link to a directory made the sweep read a tree the repository does not
    contain. It gets the same lstat-based decision every entry under it already had.

- **`--staged` now enumerates an UNMERGED (`U`) entry, and refuses it.** Neither `AM` nor `AMT`
  returned one, so a path left conflicted by a merge was seen by that route at all. Measured on git
  2.39.5: `:100644 000000 <sha> 0000000 U` — a single path, so the record stride is unchanged, and
  the all-zero destination mode lands it in the existing non-regular refusal rather than in a read.
  That is the honest answer: `git show :<path>` has no stage-0 blob to hand back for a conflicted
  path, so the route cannot vouch for what would be committed. Development tooling only.

- **The scanner's exit codes now mean what they are documented to mean: 1 is HITS FOUND, and nothing
  else spends it.** `loadAllowList()` sat outside every handler and `readdirSync` inside the walk
  threw a plain `Error` that no `instanceof` arm matched, so a missing allow-list and an unreadable
  directory both escaped as uncaught exceptions — which Node exits **1** for. A gate that could not
  read its own allow-list reported the code that means "I read your corpus and found identifiers in
  it", and a caller distinguishing 1 from 2 was told the opposite of the truth. Catching by type was
  the mistake: the set of things that can fail is open, so failure is now the default path and a hit
  is the exception. Development tooling only.

- **The PHI commit gate no longer reads a symbolic link under a scan root as clean.** A link
  pointing at a file full of real identifiers passed **both** of the scanner's enumerating routes,
  in the package whose whole job is removing identifiers. Development tooling only
  (`scripts/phi-scan.ts` is not in `files` and ships in no tarball); no runtime code, public export,
  `DEID_*` code, policy, profile, manifest disposition or transformed value changes.
  - **Reproduced before any fix.** A synthetic name-bearing payload — an HL7 v2 message carrying a
    person name, a DOB, an MRN, a dashed SSN and an email at a non-test domain — placed outside the
    walk roots, with a link to it at `src/leak.ts`. The all-mode sweep printed `OK — no hits` and
    exited 0; the `--staged` sweep, after `git add`, did the same. Naming the link's **target**
    explicitly returned 8 hits and exited 1 — the two floor shapes plus six from this repo's own
    structured HL7 detector. The payload was never marginal; the two routes never looked at it.
  - **Two mechanisms, two fixes.** The walk enumerates `Dirent.isFile()`, an **lstat** answer, so a
    link is neither a file nor a directory and fell out of the loop with no record that anything was
    skipped; `isDirectory()` answers false for a linked directory too, so a whole subtree vanished
    the same way (measured). The `--staged` route reads content with `git show :<path>`, and git
    stores a symbolic link as its **target path** under mode `120000`, so it scanned the path text
    and never the target's bytes. That second route is this repo's `pre-commit` hook.
  - **Neither route follows the link.** Following would read bytes the enumeration does not control
    — outside the repo, a loop, a device, a FIFO that blocks the gate forever — and git does not
    carry those bytes anyway, so a hit on them would be a claim about something no commit contains.
    The enumeration is narrowed instead: an **in-scope** entry that is not a regular file **refuses
    the scan** (exit 2, the code the scanner already used for "could not complete"), naming every
    offender rather than the first. The decision is structural on both routes — the walk admits
    `isDirectory()` and `isFile()` and refuses what is left, `--staged` admits the two regular blob
    modes and refuses what is left — so an entry kind nobody enumerated is refused too, and the kind
    tokens are labels on that decision rather than the decision itself. `--staged` reads
    `git diff --cached --raw -z` instead of `--name-only` so the destination mode is visible at all;
    a `--raw` record that does not parse refuses rather than being skipped into a shortened list.
  - **`T` (typechange) is in the `--diff-filter`, and leaving it out made the mode check unreachable
    whenever the file being replaced was already tracked.** Replacing a **tracked** regular file
    with a link is neither an add nor a modify: git raises `:100644 120000 <sha> <sha> T`, so
    `--diff-filter=AM` deleted the record before any mode could be read and the hook passed the link
    green. Measured on git 2.39.5: with `AM` the raw output for that stage is empty. Typechange
    carries a single path, exactly like `A` and `M`, so admitting it costs the record stride
    nothing — and the reverse typechange, a link replaced by a real file bearing identifiers, is now
    scanned as the ordinary file it became.
  - **A refusal names the entry's own repo-relative path and an engine-owned kind token, never the
    link target** — a target path is text off the working tree and can itself carry identifiers.
    Asserted rather than argued: the pinning payload and the link target's own filename both carry a
    synthetic person name and DOB, and every refusal message is checked to contain none of it. No
    example target path is written into this entry or the source docblock for the same reason; the
    shape is described instead.
  - **What this does not cover, each measured.** Explicit-path mode already read through a link and
    reported the target's hits; unchanged. The `--staged` path scope is unchanged (`test/fixtures/**`
    and `src/**.ts`), so a staged link outside it is still not looked at — narrowing what a scope
    admits is not widening it. That scope also bounds the gitlink half: a submodule staged at
    `test/fixtures/nested` is refused, one at `src/nested` fails the `.ts` suffix and is not looked
    at. `R` (rename) and `C` (copy) are still **not** enumerated by `--staged` at all, and that
    costs the route a **mode** check as well as content: a staged rename that also appends
    identifiers passes it, and so does renaming an **already-tracked symlink**, which git raises as
    an `R` record with a `120000` destination — in scope by path, dropped by the filter before any
    mode is read (measured on git 2.39.5; `--staged` exits 0 while the all-mode walk refuses that
    same worktree with exit 2). The `--diff-filter` is part of this route's boundary, not just the
    path set, so "refuses mode `120000`" holds only of the records the filter admits. Pre-existing
    and a scope decision, not this one; if one ever reaches the parser the stride desyncs and it
    refuses. This repo has never
    had a rule that a scan observing **no** targets should refuse, and still does not. And the
    scanner still has no tolerance for a file that vanishes between enumeration and read — a
    different defect, which fails **closed** (a read failure refuses the whole sweep with exit 2,
    measured), deliberately not addressed here.

- **The `attw` publish gate no longer passes a tarball that carries no type declarations.**
  `attw`'s CLI exits **0** when the analysed package contains no types — `getExitCode()` opens with
  `if (!analysis.types) return 0`, before the problem list is read — so for a package that ships
  declarations for seven entry points, a broken `dist/` was reported in prose and scored as a pass.
  No `--profile`, `--ignore-rules` or config value reaches that early return.
  - **Measured on this package, with the invocation it runs (`--profile node16`).** `dist/` absent,
    and `dist/` built with every `.d.ts`/`.d.cts` deleted, both printed "This package does not
    contain types." and exited 0. Deleting only the **entry** declarations exits non-zero instead:
    the build emits shared declaration chunks the manifest never names, so a partial loss leaves
    `attw` something to analyse. It is total loss that is silent. Deleting only `dist/index.mjs` and
    `dist/index.cjs` still reports every `node16` resolution green and exits 0, a missing JavaScript
    entry point being invisible to a tool that analyses types.
  - **Total loss is a window in every build, not an exotic state.** The bundler writes JavaScript in
    one pass and declarations in a later one, leaving `dist/` with `.mjs`/`.cjs` and no declarations
    for a few seconds — 6.9 s and 10.0 s across two builds measured here, on a CPU-constrained
    machine where the figure moves with load. Deliberately **not** answered with a lock, lease or
    build queue: the gate must be able to report that its own inputs were missing, whatever removed
    them.
  - **Two nets, catching different things.** A preflight requires every relative path
    `package.json` promises — `main`, `module`, `types`, `typings`, every string leaf of `exports` —
    to exist and be non-empty, and names the ones that do not; it reaches the build window and the
    missing-JavaScript case. A post-check promotes an untyped report to a failure, reaching what the
    preflight structurally cannot: declarations on disk but excluded from the tarball by `files` or
    `.npmignore`. No instance of the latter has occurred here.
  - **The post-check reads printed output, so what would hide it is refused, not tolerated.**
    `--quiet`, `--format json` and an `.attw.json` setting either were each measured to return exit 0
    with the untyped sentence unreadable; `--config-path` is refused by inference rather than
    measurement, as it moves the config file out of view. Refusal is by option name and never by
    value, over two shapes: an argv token, and a combined short-option cluster containing `q` or `f`
    — `-Pf json` means `--pack --format json`, so `-f` is never a token, and a whole-token-only
    draft of this guard returned exit 0 on an untyped pack through it. Both shapes are asserted
    against the real tool; that is a statement about two shapes, not a guarantee that none remains,
    which is what the empty-transcript check is for.
  - **`--profile node16` is unchanged, and asserted rather than assumed.** The suite pins a fixture
    shaped like this package — subpath exports into a directory — that fails without the flag and
    passes with it, through the wrapper, plus the manifest line that supplies it.
  - **No consumer-visible behaviour moved**: no API, `DEID_*` code, policy, profile, manifest
    disposition, locus or transformed value changes. What changes is that a release cannot be cut
    from a `dist/` that failed to produce its declarations.

- **A C-CDA manifest row now names one position rather than several.** A C-CDA locus is a `/`-joined
  path of element names, and the manifest aggregates entries agreeing on **all five** of locus,
  category, transform, disposition and code — and two narratives blocked the same way agree on the
  other four — so two narrative positions printing the same path arrived as a single entry with
  `count: 2`. The body narrative descent printed no sibling index at all, so on the shipped
  two-section fixture both section narratives — Results and Medications — arrived as **one** row,
  `component/structuredBody/component/section/text`, `count: 2`.
  Both narratives were still blocked, and no dose, allergy, code system or patient identifier was
  ever mis-read; what was lost was the artifact's ability to say **which** narratives it had blocked,
  in the package whose README calls that artifact the value-free manifest. A `structuredBody` is a run
  of same-named `<component>`s and a `<section>` a run of same-named `<entry>`s, so this was the
  ordinary shape of the descent, not an edge case.
  - **One rule now, in one function, for both descents.** The header sweep and the body narrative
    descent compose a path segment the same way: the bounded local name, plus `[n]` — its index
    **among its document siblings that print the same segment name** — whenever more than one sibling
    prints that name, and always when the name was refused. Previously the two descents used
    different and undocumented bases (same-named siblings in the header, all children in the body),
    so a manifest could show `<withheld>[1]` and `<withheld>[3]` with nothing between them and no way
    to tell which scheme was in play.
  - **The index is a document position, not a row number, and `docs-content/guides-ccda.md` says so.**
    A sibling that yields no locus contributes no manifest row — an empty `<text>`, an `<entry>` whose
    narrative is a `<reference value="#…"/>` into the section rather than character data, a
    `nullFlavor`-only `<id>` — and the surviving rows keep their document indices. So a manifest can
    show `component[2]` with no `component[0]` or `component[1]`, which means those two siblings had
    nothing to record, not that rows are missing. The index is therefore **not** a counter derivable
    from the manifest alone, and the guide says to count the rows rather than the indices. (The
    header has always been able to gap this way — a `nullFlavor`-only `<id>` between two real ones
    yields `id[0]`, `id[2]` on every version — and that is now explained rather than only true.)
  - **A second collision, in the header counter, measured rather than reasoned about.** Its bucket key
    was `namespaceURI|name`, a distinction a path never prints: two refused siblings in _different_
    namespaces each counted as the only one of its kind, both printed a bare `<withheld>`, and
    aggregated into one row with `count: 2`. Reproduced with a `urn:hl7-org:v3` and a
    `urn:hl7-org:sdtc` sibling under one `<patient>`. The counter now keys on the printed name, which
    closes it — and the Security entry below, whose claim that "two refused positions remain distinct
    manifest rows" did not hold in exactly that case, holds now.
  - **A refused segment always carries its index**, where a lone refusal previously printed a bare
    `<withheld>`. It is not needed for distinctness there; it is needed because `<withheld>` names
    nothing, so the index is the only "where" that position has left.
  - **What existing C-CDA manifests do and do not lose.** C-CDA loci only — no other adapter shares
    this code, and the other five are untouched. A path changes only where more than one sibling
    prints the same segment name, or a name was refused; every other path is byte-identical. Measured
    on the shipped fixture: the transformed document is byte-for-byte unchanged and exactly one
    manifest row becomes two. Surrogates and date-shift offsets derive from the value and the key,
    never from a path, so no pseudonym moved. The one place a path change is more than cosmetic is a
    consumer routing a **BYO free-text redactor** on an exact C-CDA narrative path:
    `FreeTextRedactRequest.locus` carries the same path, so a route matching
    `component/structuredBody/component/section/text` exactly now needs the indexed form.
  - **Nothing about what is de-identified moved.** Every scrub decision dispatches on the **raw**
    local name and namespace, never on the printed segment, so a refused or re-indexed segment
    degrades an audit label and changes no transform.
  - **Not closed, and deliberately.** Some segments are fixed strings rather than element names —
    `structuredBody`, `nonXMLBody/text`, and an interval's `low` / `high` / `center` bounds. CDA
    allows each at most once at its position; a document that repeats one anyway still prints one path
    for both, exactly as before. `docs-content/guides-ccda.md` now states the index rule and this
    scope.
- **`README.md` no longer claims the package is absent from npm.** The opening summary read "not yet
  published to npm" on the very page npm renders, directly beneath the version in npm's own header,
  so the page contradicted itself and a reader had no way to tell which half was true. It now says
  the package is published and names no version, leaving `npm view @cosyte/deid version` as the one
  source of that fact; a quoted version is exactly how the equivalent line drifted elsewhere. The
  identical claim in `CLAUDE.md` is deliberately left alone, and so is this file's future-tense
  preamble about a release that has shipped: both belong to cross-repo items spanning several repos,
  and correcting one repo's copy inside this change would fragment them.
- **`PUBLIC-SURFACE-HYGIENE` (founder directive 2026-07-27): internal project bookkeeping removed from
  every surface a consumer reads, and the corrections that fell out of it.** Item identifiers, phase
  and roadmap-section language and ADR numbers are gone from `README.md`, `docs-content/` and the
  `src/` JSDoc that compiles into `dist/**/*.d.ts` + `*.d.cts` and renders on hover in a consumer's
  editor. Measured on `d105b6d` with the rule set that shipped with the gate: `src/` doc comments
  **105 hits (60 line-pass + 45 reflow-only) across 30 of 44 source files**, built `dist/**/*.d.ts`
  **49 lines** and `*.d.cts` **49 more**, npm metadata **0**, `src/` string literals **0** (over 1,134
  extracted literal lines), public markdown **0 by rule**. All now 0.
  - **The "0 by rule" figure was an artefact of the rule set, and this is the finding worth keeping.**
    The public markdown still carried **18 lines** of "arrive in later phases" / "are a deferred later
    phase", the clause-terminal shape the phase rule deliberately does not match, because
    determiner-plus-`phase` collides with ordinary clinical English ("the acute phase reactant", "a
    Phase III trial"). Cleared by hand, along with **19** bare `(§4.6)` roadmap-section citations and
    **17** clause-terminal instances in `src/`. A count is a function of the rule set.
  - **Seven of those 18 markdown lines were also factually false**, on pages published to
    docs.cosyte.com: they said no format adapter was wired and that the remaining adapters were still
    to come, in a package shipping all six, and that the bring-your-own free-text redaction interface
    was not yet available when it is (`redactor`). Corrected.
  - **Two limitations restated exactly rather than as pending work, because cutting the roadmap
    pointer would otherwise have upgraded each into a capability the code does not provide.** The X12
    guide and adapter docs said provider / organization identity could be suppressed with a widening
    policy. It cannot: the retention is structural, in the extractor, and no `DeidOptions`, policy or
    profile setting reaches it. `restricted-zip.ts` said a consumer needing a different Census vintage
    supplies their own via a policy. They cannot: `RESTRICTED_ZIP3` is a fixed export and
    `DeidPolicy` carries only `name` + `transforms`. Neither behaviour changed; both descriptions did.
  - **The class is now gated, which is the half that stops it regrowing.**
    `scripts/check-no-internal-refs.sh` (`pnpm check:no-internal-refs`) plus
    `.github/workflows/no-internal-refs.yml` scan `README.md`, `LICENSE`, `docs-content/`, the npm
    `description` + `keywords`, `src/` doc comments and `src/` string literals, line by line and
    paragraph-joined, and self-test in both directions before reporting. Ported from `ncpdp`'s copy
    (which carries the string-literal fourth pass, the plural phase stem and `/` in the ADR separator
    class) with `transform`'s `roadmap §` arms, which alone found 35 of this repo's citations. The
    negative self-tests pin the reference material a shape-keyed rule would destroy: `PID-3`, `OBX-5`,
    `CX-5`, `NM1-03`, `REF-01`, `ICD-10-CM`, `HL7-V2`, `FHIR-R4`, `DICOM-SR`, `NCPDP-SCRIPT`,
    `X12-837P`, and (checked against every rule) a bare `§164.514(b)(2)(i)(C)`. A rule keyed on `§`
    alone was considered and refused: `§` here is how this package cites the regulation it implements.
  - **A refuter refuted the first version of this gate, and the finding is worth keeping.** Three
    source files embed raw NUL bytes inside string literals: two in `context.ts` as an HMAC domain
    separator, eight in `manifest.ts` and `report.ts` as the field separator in a composite Map key.
    `awk` passed them into the string-literal pass buffer, GNU grep classified that whole buffer as
    binary, and a seeded violation therefore reported "binary file matches" against an already-deleted
    temp path, with no rule, no source file, no line number and remediation advice pointing at an
    encoding that is valid UTF-8. It exited through the incomplete-scan refusal, which runs before the
    located hits from the other three passes print. The gate still failed closed throughout, so
    nothing could escape it, but it could not say what it had caught. Both extractors now strip the
    byte, and the script header (which had asserted "it costs this pass nothing", naming one file
    instead of three) is corrected.
  - **A third pass then refuted the correction, which is the part worth recording.** The fix worked;
    the sentence justifying it did not. It claimed deleting the NUL "can only ever join two tokens
    into an over-report", and a refuter demonstrated the opposite on two inputs where deleting the
    byte erases a word boundary or completes a clinical lookbehind and flips a red to a green. It
    also called all ten NULs cryptography when eight are Map-key separators. The code is unchanged
    and the under-report is now written down as a residual with both demonstrated inputs, rather than
    traded for an equal and opposite one.
  - **No runtime behaviour, public API, policy, transform, disposition code, locus map or leak
    guarantee changed.** The full local ladder was green on the remediated tree: typecheck, lint,
    `format:check`, the PHI scan, 372 tests in 33 files, the gating coverage run, `build`, `attw` and
    `pnpm smoke`.
  - **Deferred, recorded rather than silently skipped.** Nine of this repo's thirteen pending
    changesets carry item identifiers, phase or roadmap-section language. The release pipeline's
    `release-notes.mjs` translates before it refuses, so it is not known whether they block a release
    here; that is a separate surface with a separate gate and it was not touched, because a live
    release run and an open version PR were in flight.

### Security

- **The value-free manifest could carry clinical narrative from a malformed document, on defaults,
  with no options set, and the Expert-Determination support report carried it onward.** Each
  per-format adapter names a manifest `locus` by interpolating the identifier at that position: an
  HL7 v2 segment id, a C-CDA element local name, a FHIR element name and `resourceType`, an X12
  segment id and `ST-01`, an NCPDP segment code. None of those was checked before it was
  interpolated, and none of the upstream parsers is obliged to hand back an identifier there: on a
  line or an element it cannot recognize, a parser reports whatever bytes stood in that position. On
  an unrecognized HL7 narrative continuation line that content is clinical prose, and it was written
  verbatim and unbounded into the manifest. Measured on the affected builds: a locus of 200,039 bytes
  from a 200,010-byte input, reproduced on `deidentifyHl7(msg, {})`, with the equivalent reproduced
  for C-CDA, FHIR, X12 and NCPDP. `buildExpertDeterminationSupportReport()` copies each locus into
  `perLocus`, so the leak travelled into the structured object a consumer is meant to hand to an
  outside statistician. `formatExpertDeterminationSupportReport()`'s Markdown rendering does not print
  loci and was not affected.

  **Every identifier read out of a document is now checked against the shape its position promises
  before it enters a locus**, against the cited spec for that format (HL7 v2 Ch. 2 §2.5 three-character
  segment identifiers; ASC X12.6 two-to-three-character segment ids and the three-character `ST-01`;
  the FHIR `[A-Za-z][A-Za-z0-9]{0,63}` element-name rule; an ASCII XML name with an explicit
  64-character ceiling, since the XML `Name` production has none; two-character NCPDP codes). A
  conforming identifier is returned **byte-identical**, so a well-formed document produces exactly the
  manifest it produced before.

  **The DICOM manifest is deliberately unchanged**, because its locus is not built from document bytes:
  the tag is normalised by the parser, the keyword is a static table string, and a sequence-context
  entry is a composed `TAG[index]`. Two regression tests now pin that, one on a sequence-context entry
  and one on a Part 6 attribute name longer than 64 characters.

  **A refusal is recorded rather than silently truncated.** A non-conforming identifier is refused
  whole (truncating to N characters would still emit the first N characters of the content) and the
  locus reads the new public `WITHHELD_LOCUS_TOKEN` (`<withheld>`) plus the structural index of that
  position, so two refused positions remain distinct manifest rows and no count is quietly merged.
  **Stated as a bound, not an impossibility:** content that happens to match the shape, such as a
  narrative line whose entire content is three letters, is indistinguishable from a real segment
  identifier and is still echoed.

  **Error messages were not affected and are unchanged.** Every `DeidError` this package raises is a
  fixed sentence with nothing interpolated.

  **If you have `0.0.2` installed:** upgrade, and treat any manifest, log, or Expert-Determination
  support report produced by `0.0.2` or earlier from input that was not spec-clean as potentially
  carrying PHI, on the same footing as the input document itself. The de-identified output documents
  were never affected: this was the audit artifact, not the wire.

- **`deidentifyDicom()` no longer returns a dataset carrying the input file's parse warnings.** The
  delegated PS3.15 Annex E pass copies `Dataset.warnings` across from the source dataset, so the
  de-identified `Dataset` arrived holding diagnostics written about the bytes as they were _before_
  anything was removed, and an upstream parse warning may quote a value it could not interpret (a
  55,093-byte warning was reproduced end to end from an unsupported Specific Character Set term). A
  parse warning about the input is not part of the de-identification contract, which is the same
  reasoning the C-CDA adapter already applies at its own re-parse. The warnings raised by the pass
  itself are unchanged and still returned on `DicomDeidResult.warnings`.

- **The CI checks that run on a pull request now block the merge.** Until now `main` had no
  branch-protection rules at all, so `ci` (typecheck, lint, format, the PHI scan, the tests, the
  gating coverage run, the build, `attw`, the dual ESM/CJS root-entry import check) and CodeQL could
  every one go red
  and the merge would still land, on the branch that publishes a de-identification package. A
  repository ruleset now requires those checks, restricted to the GitHub Actions app so a status of
  the same name cannot be posted by anything else, and blocks branch deletion and force-push on
  `main`. **Scope of the claim, stated narrowly:** this makes a red check _binding_; it does not make
  a check _correct_, and nothing inside this repository can observe the ruleset; the protection is
  not verifiable from these files. See the banner in `.github/workflows/ci.yml` before splitting a
  required job.
- **The release smoke (`pnpm smoke`) now runs in CI, and a red one blocks the merge.** It had been
  described in this file and in its own header as a CI gate after `build` while running in **no job**,
  here or in the shared pipeline; it had only ever run on the local verify ladder. A documented gate
  that never executes is worse than a missing one, because the description asserts a protection
  nothing provides. `.github/workflows/smoke.yml` now runs `pnpm build` then `pnpm smoke` on every
  pull request on the Node 22 and 24 matrix, and the branch ruleset requires both of its contexts.
  **This is not the same check as the shared pipeline's root-entry `Dual ESM/CJS smoke` step,** which
  stats and loads `dist/index.*` only and is blind to a broken subpath, a missing headline export, a
  regressed shared-core chunk and an HL7 leak through the built artifact. (That last one is scoped to
  HL7 on purpose; the cross-format zero-leak and clinical-survivor gates are `test/corpus/`, which
  runs from source under `pnpm test`.) **The smoke's scope is now derived rather than listed:** it
  reads the published subpaths out of `package.json`'s `exports`, excludes only entries that are
  structurally data (a bare `.json` target) rather than any hand-maintained key list, and refuses to
  run when its headline-export map disagrees with the rest. A subpath published without coverage
  fails the gate instead of being silently skipped.
- **What the required test job SELECTS is now checked, not just that the job ran.** A required job
  gates its steps; it does not gate what those steps select. `pnpm test` / `pnpm test:coverage` run
  whatever the `include` glob in `vitest.config.ts` selects, and the shared `@cosyte/vitest-config`
  supplies no `include` of its own, so that single repo-local line was the sole selector for every
  test here. Narrowing it to the per-format directories stopped `test/corpus/leak-corpus.test.ts` —
  the cross-format zero-leak and over-scrub corpus, this package's headline safety gate — with every
  required check still green. **Coverage could not backstop it:** coverage is measured over `src/`
  only, and the corpus re-walks `src/` paths the per-format suites already cover, so dropping it cost
  close to zero coverage percent, which is what made it silent rather than merely risky.
  `scripts/check-test-selection.ts` (`pnpm check:test-selection`, and
  `.github/workflows/test-selection.yml` under it) now asks vitest for its resolved selection and
  reds when a module in its subject is missing from it, so an `exclude`, a `projects` split and a
  narrowed `include` are all caught alike. Because resolving the config cannot see the command line,
  it separately requires the two test scripts CI invokes to equal one of two exact bodies, so a path
  filter, an alternate config, a project filter, a shard, a wrapper and a delegation to another
  script are simply not one of those bodies. **Its subject is derived, not listed:** the modules that
  must run are those importing one of the seven published `exports` subpaths, plus those referencing
  the PHI scanner, so no hand-editable list inside the gate decides its own scope. It re-proves on
  every run that it can still red, by seeding the removals it exists to catch, and it seeds three of
  its own derivations, which is not the same as proving the subject is derived large enough: it does
  not check that each subpath maps to its own source, and it does not cover the specifier resolver,
  so a change to either of those two functions is reviewed by a person or not at all. **Scope of the
  claim, stated
  narrowly:** 32 of the 33 test files are watched by a name-independent rule and the remaining one by
  the filename shape alone, which the check prints as a number; a config that can tell which run it
  is in is not caught (29 of 33 suites can stop running with the check green); a specifier rewritten
  into a form the check does not resolve, such as a substitution, a query suffix or a resolver alias,
  leaves its subject and is caught today by `typecheck` or `lint` rather than by this check; `.skip`
  inside a selected file is not selection and is not seen; and the new context is deliberately not
  required by the ruleset until it has run on `main`.
- **Weekly dependency version updates are now watched.** The repository had no Dependabot
  configuration, so its zero open update PRs meant nothing was looking, not that nothing was stale.
  Scoped honestly: this buys _version_ updates on a schedule, not automatic security-fix PRs, which
  are a repository setting rather than a config key. The config records what it still cannot see
  either, chiefly that the sibling parsers are consumed from `file:` tarballs under `vendor/`, which
  Dependabot does not bump.
- Pseudonymization/keyed-hash are **keyed** (HMAC-SHA-256) by design: an unsalted hash of an identifier
  is re-identifiable (§164.514(c)). The engine never falls back to an unkeyed transform; the key and the
  per-patient date-shift offset never appear in the output or manifest.
