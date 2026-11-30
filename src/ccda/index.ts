/**
 * `@cosyte/deid/ccda`: the **C-CDA de-identification adapter**. The C-CDA binding of the
 * format-agnostic core: it locates PHI **structurally** in an HL7 CDA R2.1 document,
 * applies the configured de-identification policy, and returns a transformed `CcdaDocument` plus the
 * core's value-free manifest.
 *
 * **`@cosyte/ccda` is an optional peer dependency**, consumed only from this subpath: a consumer who
 * only de-identifies C-CDA installs it alongside `@cosyte/deid`; the core stays third-party-dep-free.
 * The adapter reaches the CDA DOM **only** through `@cosyte/ccda`'s exported, XXE-hardened
 * `parseSecureXml` and re-serializes through the DOM node the parser hands back: it never imports the
 * XML substrate (`@xmldom/xmldom`, the parser's own ratified dependency) directly, so
 * `@cosyte/deid` declares no third-party runtime dependency of its own.
 *
 * **What it covers.** The structured PHI loci of the CDA **header participations**: `recordTarget`
 * (patient) + the nested `guardian`, and `author` / `informant` / `authenticator` /
 * `legalAuthenticator` / `dataEnterer` / `participant` / `custodian` / `documentationOf` /
 * `componentOf` (relatives / providers / contacts): via the cited {@link CCDA_LOCUS_MAP}:
 * person `<name>` and `<telecom>` removed; person-role `<id>` pseudonymized (assigning root retained,
 * SSN-rooted ids redacted); `<addr>` reduced to the safe 3-digit ZIP; `<birthTime>` / participation and
 * encounter dates generalized to year. **Fail closed** everywhere else: section narrative `<text>`
 * blocks and the unstructured `nonXMLBody` are blocked (no naive scrub); an element carrying a value
 * that is neither mapped PHI nor recognized coded/administrative structure is blocked; foreign / `sdtc`
 * elements are blocked. Coded clinical structure (the **structuredBody** entries' codes, values,
 * units, and statuses) is **retained untouched** (the over-scrub guard); a `<name>` there is a drug or
 * material name, never a person, and survives. The honesty line is unchanged: the output is
 * **"Safe-Harbor-transformed per the configured policy"**, never "de-identified".
 *
 * **Known limitations.** Narrative is block-only (no semantic narrative de-id).
 * Within the **retained** clinical body, entry-level service dates (`effectiveTime`), entry ids,
 * in-entry performer names, and family-history relative demographics are **not** de-identified:
 * exactly mirroring the HL7 v2 adapter's retained-clinical-segment boundary; forgetting one fails
 * **safe** (retained), never leaked, because the leak surface this adapter covers is the header +
 * narrative. The
 * document `id` / `title` / `code` envelope is retained (like HL7's MSH); the address generalization
 * keeps state + country (permitted) and the safe 3-digit ZIP, dropping every finer component.
 *
 * **Every one of those positions is enumerated.** A value-bearing position inside the retained body or
 * the envelope that no locus rule names is **counted and located** as an unexamined residual on
 * {@link CcdaDeidResult.unexaminedResiduals}, at its own coordinates (an element's attribute, an
 * element's direct text). The unit is that position and never the element it sits on, so a
 * `<telecom use="HP" value="...">` whose `@value` is removed still reports its `@use`, which is handed
 * through untouched. Nothing is transformed on account of it: the measurement exists so an empty
 * residual inventory can be told apart from an unmeasured one.
 *
 * @packageDocumentation
 * @module @cosyte/deid/ccda
 */

import {
  FATAL_CODES as CCDA_FATAL_CODES,
  parseCcda,
  parseSecureXml,
  resolveLimits,
  type CcdaDocument,
} from "@cosyte/ccda";

import { assertOptionsObject, deidentify, type DeidOptions } from "../deidentify.js";
import { DeidError, FATAL_CODES } from "../codes.js";
import { type DeidManifestEntry } from "../manifest.js";
import { knownCodes, readOrRefuse, rereadOrRefuse } from "../peer-error.js";
import { type UnexaminedResidual } from "../residual.js";
import { applyCcda } from "./apply.js";
import { extractCcdaLoci } from "./extract.js";
import { assertNoCcdaDisplayText } from "./display-text.js";

/** Every code a `CcdaParseError` can carry. */
const CCDA_PARSE_CODES: ReadonlySet<string> = knownCodes(CCDA_FATAL_CODES);

/** The conservative XML declaration prepended when the serialized root carries none. @internal */
const XML_DECLARATION = '<?xml version="1.0" encoding="UTF-8"?>';

/**
 * The result of de-identifying a C-CDA document: the transformed document plus the core's value-free
 * manifest of every category acted on and every locus blocked.
 *
 * @example
 * ```ts
 * import { parseCcda } from "@cosyte/ccda";
 * import { deidentifyCcda } from "@cosyte/deid/ccda";
 *
 * const result: CcdaDeidResult = deidentifyCcda(parseCcda(xml), {});
 * result.document.toString(); // transformed C-CDA XML
 * ```
 */
export interface CcdaDeidResult {
  /** The de-identified document: a fresh, independent {@link CcdaDocument}; the input is never mutated. */
  readonly document: CcdaDocument;
  /** The value-free audit of every action, in locus order (never a value, never a key). */
  readonly manifest: readonly DeidManifestEntry[];
  /**
   * The manifest's **second list**: every value-bearing position this pass handed through that **no
   * locus rule named**, counted and located. The retained clinical body's entry dates, entry ids,
   * in-entry performer names and family-history relative demographics are measured here rather than
   * passing through in silence. An empty list is a **measured zero**, not a silence.
   */
  readonly unexaminedResiduals: readonly UnexaminedResidual[];
}

/**
 * De-identify a parsed C-CDA document under a policy (Safe Harbor by default). PHI is located
 * structurally from the CDA header participations and the section narrative; the input document is
 * never mutated (the adapter re-parses its serialized form into a fresh, independent DOM to edit).
 *
 * The output is **"Safe-Harbor-transformed per the configured policy"**: it is not certified
 * de-identified, and Expert Determination is not rendered.
 *
 * @param doc - The parsed C-CDA document to de-identify (produced by `@cosyte/ccda`'s `parseCcda`).
 * @param options - The policy and (for keyed transforms: id pseudonymization) the key context. A keyed
 *   transform with no context is a fatal `DEID_NO_KEY`, never an unkeyed fallback.
 * @returns The de-identified document and the value-free manifest.
 * @throws {@link DeidError} `EMPTY_INPUT` when the document carries no serializable `ClinicalDocument`
 *   root, retains no source XML (one built by hand rather than by `parseCcda`), or is `null` or
 *   `undefined`. Any other value is read through its own `toString()`: one that does not yield
 *   well-formed C-CDA XML, such as a plain object, is `DEID_INPUT_UNPARSEABLE`; `DEID_NO_KEY`
 *   when a keyed transform is required but no key context was supplied; `DEID_INPUT_UNPARSEABLE`
 *   when the document's source XML does not pass a re-read under the parser's default safety limits
 *   (a document parsed with looser `limits` can fail it, and so can one parsed with the default
 *   limits that lies near the byte cap, since `toString()` re-serializes it and escaping can make the
 *   text longer); `DEID_OUTPUT_INVALID` when the
 *   de-identified XML does not pass the parser's default limits, which a document parsed under
 *   those same limits can also fail, since a keyed surrogate (64 characters) can make the output
 *   larger than the input, or when a `@displayName` or the text of an `<originalText>` is left in
 *   the output and `keepDisplayText` is not set; `DEID_POLICY_INVALID` when `keepDisplayText` is set
 *   under a policy named `safe-harbor`. The parser's own error is never passed on: its code is on
 *   `parserCode`.
 * @example
 * ```ts
 * import { parseCcda } from "@cosyte/ccda";
 * import { deidentifyCcda } from "@cosyte/deid/ccda";
 * import { createDeidContext } from "@cosyte/deid";
 *
 * const context = createDeidContext({ key: process.env.DEID_KEY! });
 * const { document, manifest } = deidentifyCcda(parseCcda(xml), { context });
 * // document.getPatient()?.name === undefined  (name removed)
 * // manifest records each category + locus, never a value.
 * ```
 */
export function deidentifyCcda(doc: CcdaDocument, options: DeidOptions = {}): CcdaDeidResult {
  assertOptionsObject(options);
  // The parser retains the source XML; re-parsing it yields a fresh DOM independent of the caller's
  // model, so nothing the caller holds is ever mutated.
  const { xml, manifest, unexaminedResiduals } = transformCcdaXml(sourceOf(doc), options);
  // The tree the pass edited was built and dropped inside `transformCcdaXml`, so nothing here holds
  // it while the parser reads the output: it can be collected during that second parse rather than
  // after it. The output can be larger than the input (a keyed surrogate is 64 characters), so it can
  // pass the parser's size cap that the input was under: that is refused, never thrown raw.
  const document = rereadOrRefuse("ccda", CCDA_PARSE_CODES, () => parseCcda(xml));
  return { document, manifest, unexaminedResiduals };
}

/** The refusal for a document that retains no source XML. Fixed text this library owns. */
const NO_SOURCE_MESSAGE =
  "de-identify requires a C-CDA document produced by parseCcda, which retains its source XML; " +
  "this one has none to read";

/**
 * The source XML a document retains. `CcdaDocument.toString()` throws a bare `Error` for a document
 * built by hand rather than by `parseCcda`, and `null` or `undefined` has no such method at all: both
 * are refused with this library's own error, carrying no text of the peer's. Any other value is read
 * through its own `toString()`, and the re-read that follows refuses what is not C-CDA XML.
 */
function sourceOf(doc: CcdaDocument): string {
  try {
    return doc.toString();
  } catch {
    throw new DeidError(FATAL_CODES.EMPTY_INPUT, NO_SOURCE_MESSAGE);
  }
}

/** What {@link transformCcdaXml} hands back: the transformed XML and what the pass recorded. */
interface CcdaTransformedXml {
  readonly xml: string;
  readonly manifest: readonly DeidManifestEntry[];
  readonly unexaminedResiduals: readonly UnexaminedResidual[];
}

/**
 * Parse the source into a fresh DOM, locate, transform and write back, and serialize it. The DOM is
 * local to this call, so it is unreachable once the call returns.
 */
function transformCcdaXml(source: string, options: DeidOptions): CcdaTransformedXml {
  const dom = readOrRefuse("ccda", CCDA_PARSE_CODES, () =>
    parseSecureXml(source, resolveLimits(undefined), () => {
      /* de-id re-parses spec-clean source; parse warnings are not part of the de-id contract */
    }),
  );
  const root = dom.documentElement;
  /* v8 ignore if -- parseSecureXml refuses a source with no root element (NOT_WELL_FORMED_XML) before it returns, so it never hands back a document without one; kept so a parser that ever did is refused, not walked */
  if (root === null) {
    throw new DeidError(
      FATAL_CODES.EMPTY_INPUT,
      "de-identify requires a document with a ClinicalDocument root",
    );
  }

  const { loci, coords, unexaminedResiduals } = extractCcdaLoci(root);
  const { document, manifest } = deidentify({ loci }, options);
  applyCcda(document.loci, coords);
  // No display text beside a code may be left, unless the caller kept it on purpose.
  if (options.keepDisplayText !== true) assertNoCcdaDisplayText(root);

  // `@xmldom/xmldom` nodes serialize through `toString()` (verified round-trip); the interface makes
  // that override explicit so the serialize is not read as a base Object stringification.
  const serializable: { toString(): string } = root;
  // The root element serializes without the XML declaration, which belongs to the document, not to
  // the element, so the declaration is always put back in front of it.
  return {
    xml: `${XML_DECLARATION}\n${serializable.toString()}`,
    manifest,
    unexaminedResiduals,
  };
}

export {
  CCDA_LOCUS_MAP,
  CCDA_ENVELOPE_ELEMENTS,
  CCDA_CODED_ELEMENTS,
  isRetainedCcdaElement,
  categoryForIdRoot,
  type CcdaElementMode,
} from "./locus-map.js";
export {
  extractCcdaLoci,
  type CcdaCoord,
  type CcdaExtraction,
  type CcdaEditKind,
} from "./extract.js";
export { applyCcda } from "./apply.js";
export { type UnexaminedResidual } from "../residual.js";
export { SAFE_HARBOR_CATEGORIES, type SafeHarborCategory } from "../categories.js";
