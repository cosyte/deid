/**
 * `@cosyte/deid/ncpdp`: the **NCPDP de-identification adapter**. The NCPDP binding of the
 * format-agnostic core: it locates PHI **structurally** in a parsed `@cosyte/ncpdp`
 * **Telecommunication (vD.0)** transaction, applies the configured de-identification policy, and returns
 * the de-identified Telecom byte stream plus the core's value-free manifest.
 *
 * **`@cosyte/ncpdp` is an optional peer dependency**, consumed only from this subpath: a consumer who
 * only de-identifies NCPDP installs it alongside `@cosyte/deid`; the core stays third-party-dep-free. The
 * adapter reaches NCPDP data **only** through `@cosyte/ncpdp`'s own exported Telecom model
 * (`TelecomTransaction` / `TelecomSegment` / `TelecomField`) and its `parseTelecom` / `serializeTelecom`
 * codec: it never touches a third-party substrate.
 *
 * **What it covers (Telecom vD.0).** The Patient (`01`), Prescriber (`03`), Insurance (`04`),
 * Coordination-of-Benefits (`05`) and Prior Authorization (`12`) segments, the dates of the Claim
 * segment (`07`) and of the response DUR segment (`24`), plus the header's Date of Service:
 * - **Patient (`01`)**: name (`CA`/`CB`) and phone (`CQ`) removed; street (`CM`) and city (`CN`)
 *   removed; ZIP (`CP`) generalized to its safe 3-digit form; date of birth (`C4`) generalized to year;
 *   patient id (`CY`) pseudonymized. Gender and state retained.
 * - **Insurance (`04`)**: cardholder id (`C2`) and group id (`C1`) pseudonymized; cardholder name
 *   (`CC`/`CD`) removed. Person code retained.
 * - **Prescriber (`03`)**: the prescriber id (`DB`) removed (prescriber identifiers are in scope for
 *   NCPDP: the deliberate asymmetry with the X12 adapter, which retains provider identity).
 * - **Coordination of Benefits (`05`)**: the other-payer cardholder id (`NU`) and group id (`MJ`)
 *   pseudonymized; the other-payer date (`E8`) generalized to year.
 * - **Claim (`07`)**: the Date Prescription Written (`DE`) and the Associated Prescription/Service Date
 *   (`EP`) generalized to year; every other Claim field retained.
 * - **Prior Authorization (`12`)**: the type code (`EU`) kept in the form of a code; the number
 *   submitted (`EV`) and every other field (a representative's name or address, say) removed.
 * - **Response DUR / PPS (`24`)**: the Previous Date Of Fill (`FU`) generalized to year.
 * - **Header**: Date of Service generalized to year.
 *
 * **Fail closed.** A free-text field (`544-FY` DUR free text, `504-F4` response message) is blocked
 * wherever it appears; a segment that is neither mapped nor on the recognized clinical / financial retain
 * list (including a response Patient / Insurance segment) is blocked field-by-field. Clinical and
 * financial values (NDC drug codes, quantities, days supply, pricing amounts, DUR reason codes) are
 * **retained untouched** (the over-scrub guard). The output is **"Safe-Harbor-transformed per the
 * configured policy"**, never "de-identified".
 *
 * **NCPDP SCRIPT is REFUSED, and the refusal is a behaviour rather than a paragraph.**
 * `@cosyte/ncpdp`'s SCRIPT (ePrescribing XML) surface cannot be structurally de-identified faithfully
 * through its public API: `serializeScript` emits **only the modeled fields** (a parse → serialize
 * round-trip drops every unmodeled XML element), and the SCRIPT `Patient` model carries **no address,
 * phone, or patient-id** field. Performing a partial de-id through that surface would silently drop
 * unmodeled content and leave unmodeled patient identifiers unhandled: a false-safety hazard, which
 * the fail-closed posture forbids. So an entry point here that is handed SCRIPT **refuses it**, with a
 * typed, value-free `DEID_FORMAT_UNSUPPORTED` diagnostic naming the format and the parser-surface
 * reason, and returns no document, no manifest and no partial output at all (see
 * `./script-refusal.js`). Telecom callers are untouched by the guard.
 *
 * @packageDocumentation
 * @module @cosyte/deid/ncpdp
 */

import { parseTelecom, TELECOM_FATAL_CODES, type TelecomTransaction } from "@cosyte/ncpdp/telecom";

import { assertOptionsObject, deidentify, type DeidOptions } from "../deidentify.js";
import { type DeidManifestEntry } from "../manifest.js";
import { knownCodes, readOrRefuse } from "../peer-error.js";
import { type UnexaminedResidual } from "../residual.js";
import { applyTelecom } from "./apply.js";
import { extractTelecomLoci } from "./extract.js";
import { assertNotScriptModel, assertNotScriptText } from "./script-refusal.js";
import { assertSingleTransaction } from "./multi-transaction-refusal.js";

/**
 * The result of de-identifying an NCPDP Telecom transaction: the de-identified Telecom byte stream plus
 * the core's value-free manifest of every category acted on and every locus blocked.
 *
 * @example
 * ```ts
 * import { parseTelecom } from "@cosyte/ncpdp/telecom";
 * import { deidentifyTelecom } from "@cosyte/deid/ncpdp";
 * import { createDeidContext } from "@cosyte/deid";
 *
 * const tx = parseTelecom(raw);
 * const result: TelecomDeidResult = deidentifyTelecom(tx, {
 *   context: createDeidContext({ key: process.env.DEID_KEY! }),
 * });
 * result.telecom;  // transformed NCPDP Telecom text
 * result.manifest; // value-free audit: category + locus, never a value
 * ```
 */
export interface TelecomDeidResult {
  /** The de-identified NCPDP Telecom byte stream. */
  readonly telecom: string;
  /** The value-free audit of every action, in locus order (never a value, never a key). */
  readonly manifest: readonly DeidManifestEntry[];
  /**
   * The manifest's **second list**: every value-bearing field this pass handed through that **no locus
   * rule named**, counted and located. A retained clinical / financial segment contributes all of its
   * fields, and the fixed header contributes every position but the one Date of Service a rule reaches.
   * An empty list is a **measured zero**, not a silence.
   */
  readonly unexaminedResiduals: readonly UnexaminedResidual[];
}

/**
 * De-identify a parsed NCPDP Telecom transaction under a policy (Safe Harbor by default). PHI is located
 * structurally from the `@cosyte/ncpdp` Telecom model: the Patient / Prescriber / Insurance / COB
 * segment fields and the header Date of Service; the input transaction is never mutated (the
 * de-identified stream is re-serialized from a reconstruction).
 *
 * The output is **"Safe-Harbor-transformed per the configured policy"**: it is not certified
 * de-identified, and Expert Determination is not rendered.
 *
 * @param tx - The parsed Telecom transaction (`parseTelecom(raw)`).
 * @param options - The policy and (for keyed transforms, identifier pseudonymization) the key context.
 *   A keyed transform with no context is a fatal `DEID_NO_KEY`, never an unkeyed fallback.
 * @returns The de-identified Telecom stream and the value-free manifest.
 * @throws {@link "@cosyte/deid".DeidError} `DEID_NO_KEY` when a keyed transform is required for a
 *   category present in the transaction but no key context was supplied;
 *   `DEID_FORMAT_UNSUPPORTED` when the model handed in is an ePrescribing SCRIPT message rather than
 *   a Telecom transaction, a Telecom transmission that carries more than one transaction, or a
 *   transaction that carries more than one Patient or Claim segment, all of which this adapter
 *   refuses outright rather than half-handle.
 * @example
 * ```ts
 * import { parseTelecom } from "@cosyte/ncpdp/telecom";
 * import { deidentifyTelecom } from "@cosyte/deid/ncpdp";
 * import { createDeidContext } from "@cosyte/deid";
 *
 * const context = createDeidContext({ key: process.env.DEID_KEY! });
 * const { telecom, manifest } = deidentifyTelecom(parseTelecom(raw), { context });
 * ```
 */
export function deidentifyTelecom(
  tx: TelecomTransaction,
  options: DeidOptions = {},
): TelecomDeidResult {
  assertOptionsObject(options);
  // Refuse before anything is extracted, so a refused format can never leave a partial artifact.
  assertNotScriptModel(tx);
  assertSingleTransaction(tx);
  const { loci, coords, unexaminedResiduals } = extractTelecomLoci(tx);
  const { document, manifest } = deidentify({ loci }, options);
  const telecom = applyTelecom(tx, document.loci, coords);
  return { telecom, manifest, unexaminedResiduals };
}

/**
 * Convenience: parse raw NCPDP Telecom text, de-identify it, and return the de-identified Telecom string
 * and the value-free manifest in one call. Parse warnings are not part of the de-id contract and are
 * discarded here; call `parseTelecom` directly if you need them.
 *
 * @param raw - Raw NCPDP Telecom transaction text.
 * @param options - The policy and key context (see {@link deidentifyTelecom}).
 * @returns The de-identified Telecom string and the value-free manifest.
 * @throws {@link "@cosyte/deid".DeidError} `DEID_FORMAT_UNSUPPORTED` when the text is an XML
 *   document, which on an NCPDP surface is ePrescribing SCRIPT: it is refused before it is parsed,
 *   so no partial output exists to return; and when the transmission carries more than one
 *   transaction, or a Patient or Claim segment more than once, which is refused before anything is
 *   extracted; `DEID_INPUT_UNPARSEABLE` when `parseTelecom` refuses the text. Its own error is
 *   never passed on: the parser's code is on `parserCode`.
 * @example
 * ```ts
 * import { deidentifyTelecomString } from "@cosyte/deid/ncpdp";
 * import { createDeidContext } from "@cosyte/deid";
 *
 * const { telecom, manifest } = deidentifyTelecomString(input, {
 *   context: createDeidContext({ key: process.env.DEID_KEY! }),
 * });
 * ```
 */
export function deidentifyTelecomString(raw: string, options: DeidOptions = {}): TelecomDeidResult {
  assertOptionsObject(options);
  // Refuse before `parseTelecom` sees the bytes: a refusal that ran after a parse would already have
  // read the document it declines to handle.
  assertNotScriptText(raw);
  return deidentifyTelecom(
    readOrRefuse("ncpdp", TELECOM_PARSE_CODES, () => parseTelecom(raw)),
    options,
  );
}

/** Every code an `NcpdpTelecomParseError` can carry. */
const TELECOM_PARSE_CODES: ReadonlySet<string> = knownCodes(TELECOM_FATAL_CODES);

export {
  TELECOM_LOCUS_MAP,
  TELECOM_SEGMENT_RETAIN_FIELDS,
  TELECOM_FREE_TEXT_FIELDS,
  TELECOM_RETAIN_SEGMENTS,
  TELECOM_RETAIN_SEGMENT_REASONS,
  TELECOM_RETAINED_SEGMENT_RULES,
  type TelecomFieldMode,
  type TelecomFieldRule,
} from "./locus-map.js";
export { NCPDP_SCRIPT_REFUSAL_MESSAGE } from "./script-refusal.js";
export { NCPDP_MULTI_TRANSACTION_REFUSAL_MESSAGE } from "./multi-transaction-refusal.js";
export { extractTelecomLoci, type TelecomCoord, type TelecomExtraction } from "./extract.js";
export { applyTelecom } from "./apply.js";
export { type UnexaminedResidual } from "../residual.js";
export { SAFE_HARBOR_CATEGORIES, type SafeHarborCategory } from "../categories.js";
