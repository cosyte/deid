/**
 * Public entry point for `@cosyte/deid`: a healthcare **de-identification** engine.
 *
 * `@cosyte/deid` is **not** a parser. It is a consumer-tier library: it applies a HIPAA-grounded
 * de-identification **policy** (Safe Harbor by default) to a structurally-located model of a healthcare
 * document and returns a transformed model plus a **value-free manifest** of what it acted on. It
 * borrows the parser archetype's disciplines (typed diagnostics, immutable output, a policy/profile
 * system) but **inverts the parser's reflex**: it **fails closed**, an unrecognized structure or an
 * un-locatable identifier is blocked, never passed through as safe.
 *
 * **Honesty line (governs the whole library).** Results are **"Safe-Harbor-transformed per the
 * configured policy"**, never "de-identified", and never a claim that the output meets a regulation:
 * that determination is always the consumer's. Safe Harbor is implemented mechanically; the
 * §164.514(b)(2)(ii) actual-knowledge condition is the consumer's; Expert Determination
 * (§164.514(b)(1)) is *supported*, never *rendered* or certified here.
 *
 * The root entry ships the **format-agnostic core**: the policy engine, the five transforms, the
 * 18-category Safe Harbor model, the fail-closed rule, and the value-free manifest: tested against a
 * generic locus model. The per-format locus maps (HL7 v2, C-CDA, FHIR, X12, NCPDP, DICOM) live behind
 * the matching subpath exports.
 *
 * @packageDocumentation
 * @module @cosyte/deid
 */

// ── The output label (own module, so internal modules read it without an index cycle).
export { OUTPUT_LABEL } from "./labels.js";

/**
 * Library version string, written from `package.json#version` by the `version` script at release.
 *
 * @example
 * ```ts
 * import { VERSION } from "@cosyte/deid";
 *
 * typeof VERSION; // => "string"
 * ```
 */
export const VERSION: string = "0.2.15";

// ── What a manifest locus prints in place of an identifier the adapter would not echo.
export { WITHHELD_LOCUS_TOKEN } from "./derived-token.js";

// ── The Safe Harbor category model (45 CFR §164.514(b)(2)(i)(A) to (R)).
export {
  SAFE_HARBOR_CATEGORIES,
  SAFE_HARBOR_CATEGORY_META,
  type SafeHarborCategory,
} from "./categories.js";

// ── Stable code registries + the fatal error type.
export {
  FATAL_CODES,
  DEID_DISPOSITION_CODES,
  DeidError,
  type FatalCode,
  type DeidDispositionCode,
} from "./codes.js";

// ── The cited restricted-ZIP list (Safe Harbor §164.514(b)(2)(i)(B)).
export { RESTRICTED_ZIP3, RESTRICTED_ZIP3_SOURCE } from "./restricted-zip.js";

// ── The context holding the consumer's key material (self-redacting; never leaks).
export { createDeidContext, DeidContext, type DeidContextSpec } from "./context.js";

// ── The corpus registry: cross-document longitudinal consistency + the key contract.
export { createDeidRegistry, DeidRegistry, type DeidRegistrySpec } from "./registry.js";

// ── The five transforms.
export {
  redact,
  generalizeDate,
  generalizeZip,
  generalizeAge,
  dateShift,
  pseudonymize,
  keyedHash,
  unkeyedHash,
  type GeneralizeOutcome,
} from "./transforms/index.js";

// ── The policy engine.
export {
  SAFE_HARBOR_POLICY,
  defineDeidPolicy,
  resolvePolicy,
  KEYED_TRANSFORMS,
  type DeidPolicy,
  type DeidPolicySpec,
  type TransformName,
} from "./policy.js";

// ── Policy profiles: named, reusable presets + the widen-never-narrow contract.
export {
  SAFE_HARBOR_PROFILE,
  LIMITED_DATA_SET_PROFILE,
  defineDeidProfile,
  profileOptions,
  type DeidProfile,
  type DeidProfileSpec,
  type DeidStandard,
} from "./profile.js";

// ── Policy-scoped retention: the named classes of identifying locus a profile may keep, and record.
export {
  RETAINED_LOCUS_CLASSES,
  NO_RETAINED_LOCI,
  LIMITED_DATA_SET_DIRECT_IDENTIFIERS,
  LIMITED_DATA_SET_ADDRESS_PARTS,
  LIMITED_DATA_SET_RETENTION_CLASSES,
  isRetainableCategory,
  isRetainablePart,
  isRetainableZipCode,
  assertRetentionContract,
  assertLimitedDataSetRetention,
  retains,
  type RetainedLocusClass,
  type RetainedLocusPart,
} from "./retention.js";

// ── The party-role test: which side of §164.514(b)(2)(i)'s scope clause a party's role places it on.
export {
  classifyPartyRole,
  type PartyRoleScope,
  type PartyRoleTable,
  type PartyRoleClassification,
} from "./party-role.js";

// ── The generic locus model.
export {
  type LocusKind,
  type GenericLocus,
  type LocusModel,
  type TransformedLocus,
  type DeidDocument,
} from "./locus.js";

// ── The value-free manifest.
export { type DeidManifestEntry, type DeidResult } from "./manifest.js";

// ── The manifest's second list: positions handed through that no locus rule named.
export { type UnexaminedResidual } from "./residual.js";

// ── The engine.
export { deidentify, type DeidOptions } from "./deidentify.js";

// ── The BYO free-text redaction interface: the library ships the interface, never a detector.
export {
  type FreeTextRedactor,
  type FreeTextRedactionRequest,
  type FreeTextRedactionResult,
} from "./redactor.js";

// ── The Expert-Determination *support* report: supports a determination, never renders one.
export {
  EXPERT_DETERMINATION_DISCLAIMER,
  buildExpertDeterminationSupportReport,
  formatExpertDeterminationSupportReport,
  type ExpertDeterminationSupportReport,
  type ExpertDeterminationReportOptions,
  type CategoryCoverage,
  type DispositionSummary,
  type RetainedQuasiIdentifier,
  type KeyedSurrogateResidual,
  type QuasiIdentifierClassInput,
  type QuasiIdentifierStatistics,
  type ReportDisposition,
} from "./report.js";
