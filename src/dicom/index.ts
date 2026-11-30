/**
 * `@cosyte/deid/dicom`: the **DICOM de-identification adapter**. The DICOM binding of the format-agnostic
 * core, and the one adapter that **delegates rather than reimplements**:
 * `@cosyte/dicom` already ships the **PS3.15 Annex E** de-identification (the Basic Application Level
 * Confidentiality Profile: tag-level removal of Patient Name/ID/BirthDate, institution, referring physician,
 * dates and the enumerated Annex E attributes; consistent Study/Series/SOP-Instance **UID remapping** so
 * relationships survive; private-tag removal; and the "Patient Identity Removed = YES" + De-identification
 * Method metadata). This adapter **orchestrates** that pass under the unified policy and **folds its
 * report into the unified manifest**: it never re-does Annex E. The report is not value-free, so every tag
 * taken from it is held to a tag's shape first.
 *
 * **`@cosyte/dicom` is an optional peer dependency**, consumed only from this subpath: a consumer who only
 * de-identifies DICOM installs it alongside `@cosyte/deid`; the core stays third-party-dep-free. The adapter
 * reaches DICOM data **only** through `@cosyte/dicom`'s own `parseDicom` / `deidentify` / `serializeDicom`
 * surface: it never touches a third-party substrate and never inspects bytes directly.
 *
 * **Fail closed.** With no option named, the run applies the **full Basic Profile with no Retain/Clean
 * deviations**: every private tag is removed, every UID is consistently remapped, and no identifying metadata
 * is retained. The output is **"Safe-Harbor-transformed per the configured policy"**, never "de-identified".
 *
 * **Three Annex E options a caller can name.** `annexEOptions` takes Clean Descriptors, Retain Patient
 * Characteristics and Retain Device Identity ({@link DICOM_ANNEX_E_OPTIONS}). Each is applied by the
 * delegated pass, declared by its CID 7050 term, and every attribute a Retain option keeps is a `retained`
 * row of the manifest. A sequence the pass cleans keeps its items, so this adapter removes it. Each option
 * keeps something Safe Harbor removes, so a run under the reserved `safe-harbor` label that names one is
 * refused; any option not offered is refused too, never ignored.
 *
 * **The declaration is machine-readable, not only prose.** Beside the De-identification Method text the
 * delegated pass writes to `(0012,0063)`, this adapter writes the **CID 7050** coded terms for the profile
 * and for every option it applied into De-identification Method Code Sequence `(0012,0064)`, so a receiving
 * archive can branch on a code rather than parse an English sentence. Every option it **withheld** is
 * declared by its coded term on the returned result and never in that sequence, because that sequence
 * carries the codes corresponding to the Profile and Options *used*. The scope over which replacement-UID
 * referential integrity holds is on the result too. The adapter **refuses to declare rather than declare
 * wrongly**: a profile or an option the vocabulary cannot name aborts the pass, and so does a declaration
 * this run cannot read back out of its own serialized output.
 *
 * **The pixel hazard is surfaced, never cleaned.** This is a **metadata-only** de-identifier: it cannot
 * inspect or clean pixels, so recognizable text **burned into the image** (Safe Harbor category Q) is not
 * removed. When Pixel Data is present and not affirmatively marked free of burned-in annotation, the result
 * carries `burnedInAnnotationHazard === true` and the `DICOM_BURNED_IN_ANNOTATION_NOT_REMOVED` warning, and
 * `metadataOnly` is **always** `true`. Such output is **not** safe to release on metadata alone: the pixels
 * need a pixel-capable review (a future `@cosyte/dicom-pixel`).
 *
 * @packageDocumentation
 * @module @cosyte/deid/dicom
 */

import type { Buffer } from "node:buffer";

import { deidentify as dicomDeidentify, parseDicom, type Dataset } from "@cosyte/dicom";

import {
  assertValueBytes,
  BURNED_IN_ANNOTATION_CODE,
  deriveUnexaminedResiduals,
  foldReport,
  foldWarnings,
} from "./fold.js";
import {
  attachMethodCodeSequence,
  INPUT_METHOD_CODE_SEQUENCE_DROPPED_WARNING,
  serializeVerified,
  TAG_DEIDENTIFICATION_METHOD_CODE_SEQUENCE,
} from "./method-sequence.js";
import {
  BREED_REGISTRATION_REMOVED_WARNING,
  removeBreedRegistration,
} from "./breed-registration.js";
import { removeCleanedSequences } from "./cleaned-sequences.js";
import {
  assertNoCodeMeaning,
  CODE_MEANING_REMOVED_WARNING,
  LONG_CODE_VALUE_REMOVED_WARNING,
  recordCodeMeaningRemovals,
  stripCodeMeaning,
} from "./code-meaning.js";
import { DICOM_PARSE_CODES, delegateOrRefuse, dicomInputOffset } from "./peer-errors.js";
import { resolveDicomOptions } from "./policy-map.js";
import type {
  DicomBufferDeidResult,
  DicomDeidOptions,
  DicomDeidResult,
  DicomDeidWarning,
} from "./types.js";
import { resolveUidReferentialIntegrity } from "./uid-scope.js";
import { assertOptionsObject } from "../deidentify.js";
import { readOrRefuse } from "../peer-error.js";

/**
 * Run the pass once: delegate Annex E, attach the coded declaration, and verify that this run's own
 * serialized output reads that declaration back unchanged.
 *
 * **The order is the contract.** The coded declaration is resolved *first*, before anything is
 * delegated, so a profile or an option CID 7050 cannot name aborts with neither a de-identified dataset
 * nor de-identified bytes ever coming into existence. Verification runs *last*, over the bytes actually
 * returned, so output stamped Patient Identity Removed YES never leaves carrying a coded claim the pass
 * could not read back.
 *
 * **The returned dataset carries no parse warnings from the input file.** Those describe the bytes as
 * they were *before* anything was removed, so they are not part of the de-identification contract; the
 * warnings raised by this pass are returned on the result instead. The rebuild that drops them is the
 * same rebuild that attaches `(0012,0064)`: only the root needs it, since every nested `Item` is
 * constructed with an empty warnings array by both the parser and the Annex E pass.
 *
 * **The unexamined-residual measurement is derived over the dataset that is actually returned**, the
 * attached sequence included, so it stays a true statement about the artifact the caller holds. That
 * keeps the derivation literal in the way it already is for the Patient Identity Removed and
 * De-identification Method attributes the delegated pass writes: this adapter holds no list of tags to
 * forgive, because a stale entry in one would hide a real attribute rather than a self-signature.
 *
 * The bytes are returned alongside the result so {@link deidentifyDicomBuffer} does not serialize a
 * second time: the buffer entry point hands back exactly the bytes the verification read. With `whole`
 * false (the dataset entry point, which returns no bytes) they are the bytes in front of the Pixel Data
 * value, so the value is never copied for a check that does not read it.
 *
 * @internal
 */
function runDicomPass(
  dataset: Dataset,
  options: DicomDeidOptions,
  whole: boolean,
): { readonly result: DicomDeidResult; readonly bytes: Buffer } {
  // Resolved before anything is delegated: an option the adapter does not offer, one the policy's label
  // forbids, or a profile or option the vocabulary cannot name refuses the pass here, with no dataset
  // and no bytes produced.
  const resolved = resolveDicomOptions(options);
  const { declaration } = resolved;
  // An element with no value bytes (a copy made by object spread) is refused here, typed, rather than
  // reaching the delegated pass, which fails on it with the peer's own TypeError or acts on it unread.
  assertValueBytes(dataset);
  const inputCarriedMethodCodes = dataset.has(TAG_DEIDENTIFICATION_METHOD_CODE_SEQUENCE);

  const delegateOptions: Parameters<typeof dicomDeidentify>[1] = {
    retain: resolved.retain,
    deidentificationMethod: resolved.deidentificationMethod,
    ...(resolved.uidRoot !== undefined ? { uidRoot: resolved.uidRoot } : {}),
    ...(resolved.uidMap !== undefined ? { uidMap: resolved.uidMap } : {}),
  };
  // Table E.1-1 lists no Code Meaning and no Long Code Value, so the pass would keep each one in the
  // items it walks: both are free text, so they are taken out of a copy of the input first, and the
  // pass encodes every sequence it keeps without them. Each removal is recorded below, once the
  // output is known.
  const codeMeaning = stripCodeMeaning(dataset);
  // The peer's own error is never passed on: its message can repeat an option the caller passed.
  const delegated = delegateOrRefuse(() => dicomDeidentify(codeMeaning.dataset, delegateOptions));
  // A sequence the pass cleaned still holds its items, free-text Code Meaning included: it is dropped
  // when the root is rebuilt below, and recorded removed, before anything is serialized or folded.
  const cleaned = removeCleanedSequences(delegated.dataset, delegated.report);
  // Table E.1-1 lists no breed registration, so the pass kept it: it names one animal and leads to
  // its owner, so it is dropped in the same rebuild, recorded removed, and named in a warning.
  const breed = removeBreedRegistration(delegated.dataset, cleaned.report);
  const removed = new Set([...cleaned.removed, ...breed.removed]);

  const result = attachMethodCodeSequence(delegated.dataset, declaration.appliedTerms, removed);
  // A Code Meaning or Long Code Value gets a row only where its item is in what is returned, and none
  // may be left.
  const meanings = recordCodeMeaningRemovals(result, breed.report, codeMeaning.stripped);
  const { report } = meanings;
  assertNoCodeMeaning(result);
  const bytes = serializeVerified(result, declaration.appliedTerms, whole);

  const warnings: readonly DicomDeidWarning[] = Object.freeze([
    ...foldWarnings(report.warnings),
    ...(inputCarriedMethodCodes ? [INPUT_METHOD_CODE_SEQUENCE_DROPPED_WARNING] : []),
    ...(breed.removed.size > 0 ? [BREED_REGISTRATION_REMOVED_WARNING] : []),
    ...(meanings.recorded ? [CODE_MEANING_REMOVED_WARNING] : []),
    ...(meanings.recordedLongCodeValue ? [LONG_CODE_VALUE_REMOVED_WARNING] : []),
  ]);

  return {
    bytes,
    result: Object.freeze({
      dataset: result,
      manifest: foldReport(report),
      // The Annex E pass is delegated, so the measurement is DERIVED from what it returned rather than
      // enumerated from a map this adapter does not hold: an attribute present in the result that the
      // report does not account for is one no rule reached. Nested sequence items and the Part 10 File
      // Meta group included, and a structure that will not yield its positions fails the pass rather
      // than emit a partial count.
      unexaminedResiduals: deriveUnexaminedResiduals(result, report),
      warnings,
      metadataOnly: true,
      burnedInAnnotationHazard: warnings.some((w) => w.code === BURNED_IN_ANNOTATION_CODE),
      retained: Object.freeze([...report.retained]),
      deidentificationMethodCodes: declaration.appliedTerms,
      optionDeclarations: declaration.optionDeclarations,
      uidReferentialIntegrity: resolveUidReferentialIntegrity(options.uidMap),
    }),
  };
}

/**
 * De-identify a parsed DICOM dataset under a policy (Safe Harbor by default). Delegates the tag-level work to
 * `@cosyte/dicom`'s PS3.15 Annex E `deidentify` (Basic Application Level Confidentiality Profile), then folds
 * its report into the unified manifest, holding every tag taken from it to a tag's shape: one that fails
 * reads `<withheld>` with its position. The input dataset is **never mutated**: a fresh
 * de-identified {@link Dataset} is returned.
 *
 * The output is **"Safe-Harbor-transformed per the configured policy"**: it is not certified de-identified,
 * and it is **metadata-only**: pixels are not inspected, so a burned-in-annotation hazard is *flagged*, never
 * cleaned. Always check {@link DicomDeidResult.burnedInAnnotationHazard} before releasing an image.
 *
 * The returned dataset carries **no parse warnings from the input file**. Those describe the bytes as they
 * were *before* anything was removed, so they are not part of the de-identification contract; the warnings
 * raised by **this pass** are returned separately on {@link DicomDeidResult.warnings}.
 *
 * The output **declares itself in the standard's own vocabulary**. The CID 7050 coded terms for the
 * profile and for every option the run applied are written to De-identification Method Code Sequence
 * `(0012,0064)` beside the unchanged `(0012,0063)` text and `(0012,0062) YES`; every option the run
 * **withheld** is declared on {@link DicomDeidResult.optionDeclarations} and never in that sequence, and
 * the scope over which replacement-UID referential integrity holds is on
 * {@link DicomDeidResult.uidReferentialIntegrity}.
 *
 * @param dataset - The parsed dataset (`parseDicom(bytes)`).
 * @param options - The policy, the Annex E options to apply (none by default), and (for cross-file UID
 *   consistency) a shared `uidMap` / `uidRoot`.
 * @returns The de-identified dataset, the value-free manifest, the coded declaration, the warnings, and
 *   the metadata-only stance.
 * @throws {@link DeidError} `DEID_POLICY_INVALID` when `annexEOptions` names an option this adapter does
 *   not offer, names one twice, or names any option under a policy named `safe-harbor`: each keeps
 *   something Safe Harbor removes.
 * @throws {@link DeidError} `DEID_FORMAT_UNSUPPORTED` when Clean Descriptors cleaned a sequence nested
 *   inside a sequence the pass kept: its items would keep their text, and only a top-level sequence is
 *   removed. Also when the pass kept a sequence sent as UN of a defined length, which cannot be read
 *   into items, so a Code Meaning in it could not be removed.
 * @throws {@link DeidError} `DEID_POSITIONS_UNENUMERABLE` when a dataset, a sequence item or the Part 10
 *   File Meta group will not yield its positions, so no honest count exists for this study, or when an
 *   element carries no value bytes (a copy of an `Element` made by object spread keeps no `rawBytes`;
 *   copy one through the `Element` constructor instead).
 * @throws {@link DeidError} `DEID_DECLARATION_UNNAMEABLE` when a profile or an Annex E option in play has
 *   no naming term in CID 7050, so the coded declaration could only be an approximation.
 * @throws {@link DeidError} `DEID_OUTPUT_INVALID` when the coded declaration cannot be read back out of
 *   this run's own serialized output, so the pass cannot vouch for what a downstream reader will see,
 *   or when a Code Meaning `(0008,0104)` or a Long Code Value `(0008,0119)` is found in the output
 *   dataset or in the bytes read back outside that declaration.
 * @throws {@link DeidError} `DEID_FORMAT_UNSUPPORTED` when `@cosyte/dicom`'s Annex E pass refuses the
 *   dataset (an object under a JPIP Referenced Transfer Syntax), and `DEID_POLICY_INVALID` when it
 *   refuses the `uidRoot`. Its own error is never passed on; its code is on `parserCode`.
 * @example
 * ```ts
 * import { parseDicom } from "@cosyte/dicom";
 * import { deidentifyDicom } from "@cosyte/deid/dicom";
 *
 * const { dataset, manifest, burnedInAnnotationHazard } = deidentifyDicom(parseDicom(part10));
 * manifest; // value-free: category + (gggg,eeee) Keyword + action, never a value
 * if (burnedInAnnotationHazard) {
 *   // do NOT release: pixels may still carry burned-in PHI
 * }
 * ```
 */
export function deidentifyDicom(dataset: Dataset, options: DicomDeidOptions = {}): DicomDeidResult {
  assertOptionsObject(options);
  return runDicomPass(dataset, options, false).result;
}

/**
 * Convenience: parse a DICOM Part 10 byte stream, de-identify it, and re-serialize, returning the
 * de-identified bytes and the value-free audit in one call. The re-serialized bytes are a fresh Part 10
 * buffer; the input buffer is never mutated.
 *
 * As with {@link deidentifyDicom}, the result is **metadata-only**: check
 * {@link DicomBufferDeidResult.burnedInAnnotationHazard} before persisting or sharing the bytes.
 *
 * @param bytes - Raw DICOM Part 10 bytes.
 * @param options - The policy, the Annex E options to apply (none by default), and (for cross-file UID
 *   consistency) a shared `uidMap` / `uidRoot`.
 * @returns The de-identified Part 10 bytes and the value-free audit.
 * @throws {@link DeidError} `DEID_INPUT_UNPARSEABLE` when `parseDicom` refuses the bytes. Its
 *   `DicomParseError` is never passed on, since its `snippet` holds raw bytes of the file: the
 *   `DeidError` carries the parser's code on `parserCode` and, when the parser counted it from the
 *   start of the buffer, the `byteOffset`.
 * @throws {@link DeidError} Every code {@link deidentifyDicom} throws, for the same reasons.
 * @example
 * ```ts
 * import { deidentifyDicomBuffer } from "@cosyte/deid/dicom";
 *
 * const { bytes, manifest, burnedInAnnotationHazard } = deidentifyDicomBuffer(part10);
 * if (!burnedInAnnotationHazard) fs.writeFileSync("clean.dcm", bytes);
 * ```
 */
export function deidentifyDicomBuffer(
  bytes: Buffer | Uint8Array | ArrayBuffer,
  options: DicomDeidOptions = {},
): DicomBufferDeidResult {
  assertOptionsObject(options);
  // The parser's own error is never passed on: its `snippet` holds raw bytes of the file. An
  // `ArrayBuffer` is handed to `parseDicom` as a view of the same memory, never copied: reading one
  // directly is deprecated in `@cosyte/dicom` 0.2.
  const dataset = readOrRefuse(
    "dicom",
    DICOM_PARSE_CODES,
    () => parseDicom(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes),
    dicomInputOffset,
  );
  const { result, bytes: serialized } = runDicomPass(dataset, options, true);
  return Object.freeze({
    // Exactly the bytes the round-trip verification read the coded declaration back out of: the buffer
    // entry point never re-serializes, so it cannot hand back bytes that were never verified.
    bytes: serialized,
    manifest: result.manifest,
    unexaminedResiduals: result.unexaminedResiduals,
    warnings: result.warnings,
    metadataOnly: true,
    burnedInAnnotationHazard: result.burnedInAnnotationHazard,
    retained: result.retained,
    deidentificationMethodCodes: result.deidentificationMethodCodes,
    optionDeclarations: result.optionDeclarations,
    uidReferentialIntegrity: result.uidReferentialIntegrity,
  });
}

export { BURNED_IN_ANNOTATION_CODE } from "./fold.js";
export { BREED_REGISTRATION_REMOVED_CODE } from "./breed-registration.js";
export { CODE_MEANING_REMOVED_CODE, LONG_CODE_VALUE_REMOVED_CODE } from "./code-meaning.js";
export { DICOM_ANNEX_E_OPTIONS, type DicomAnnexEOption } from "./annex-e-options.js";
export { INPUT_METHOD_CODE_SEQUENCE_DROPPED_CODE } from "./method-sequence.js";
export {
  CID_7050,
  CID_7050_CONTEXT_GROUP_UID,
  CID_7050_VERSION,
  type DicomCodedTerm,
  type DicomOptionDeclaration,
  type DicomOptionStatus,
} from "./method-codes.js";
export type { DicomUidReferentialIntegrity, DicomUidScope } from "./uid-scope.js";
export { type UnexaminedResidual } from "../residual.js";
export type {
  DicomDeidOptions,
  DicomDeidResult,
  DicomBufferDeidResult,
  DicomDeidWarning,
} from "./types.js";
export { SAFE_HARBOR_CATEGORIES, type SafeHarborCategory } from "../categories.js";
export { OUTPUT_LABEL } from "../index.js";
