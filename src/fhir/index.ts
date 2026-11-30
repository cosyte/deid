/**
 * `@cosyte/deid/fhir`: the **FHIR R4 de-identification adapter**. The FHIR binding of the
 * format-agnostic core: it locates PHI **structurally** in a parsed `@cosyte/fhir`
 * resource, applies the configured de-identification policy, and returns a transformed `FhirComplex`
 * plus the core's value-free manifest.
 *
 * **`@cosyte/fhir` is an optional peer dependency**, consumed only from this subpath: a consumer who
 * only de-identifies FHIR installs it alongside `@cosyte/deid`; the core stays third-party-dep-free. The
 * adapter reaches FHIR data **only** through `@cosyte/fhir`'s own exported model (`FhirComplex` /
 * `FhirList` / `FhirPrimitive`, `getProperty`, `resourceType`, the `complex`/`list`/`primitive`
 * constructors) and its `parseResource` / `serializeResource` codec: it never touches a third-party
 * JSON substrate, so `@cosyte/deid` declares no third-party runtime dependency of its own.
 *
 * **What it covers.** FHIR is a **graph of typed resources**, so the map splits by role:
 * - **Person resources**: `Patient` / `RelatedPerson` / `Practitioner` / `Person` (and the nested
 *   `Patient.contact` relative): `name` / `telecom` / `photo` removed; `address` → safe 3-digit
 *   ZIP; `birthDate` and every date → year.
 * - **Every resource (the universal vectors that leak from any type):** `identifier` pseudonymized by
 *   `system` (a US-SSN system removed); PHI-bearing **dates** → year; the narrative **`text.div`** blocked
 *   at any depth; **extension** values blocked (the fail-closed frontier, an unknown extension can carry
 *   any PHI, incl. an MRN in a local extension); a `Reference.display` (a person label) blocked,
 *   an identifier's `assigner.display` included, every other child of an identifier decided by its
 *   datatype's rule; an element the pass empties removed rather than written as `{}`;
 *   **embedded content** the pass does not read (an `Attachment.data` or `Attachment.url`, a
 *   `Binary.data`, a `Signature.data`, every other `base64Binary`) removed, unless the caller keeps
 *   its kind (below).
 * - **Every resource, by DATATYPE:** outside a person resource a `HumanName` is removed and an
 *   `Address` is reduced to the safe 3-digit ZIP **wherever the graph puts it**, so
 *   `Organization.contact.name` and `Location.address` are treated exactly as `Patient.name` and
 *   `Patient.address` are. Which resource carries a person's name is the producer's shaping choice;
 *   coverage does not depend on it. **Inside** a person resource the demographic map above decides, so
 *   the sweep adds nothing there and a name or an address at a person-resource property the map does
 *   not list is a residual, stated below.
 * - **Every resource's logical id, and every literal that names one:** the resource `id`, and the id
 *   part of a `Bundle.entry.fullUrl`, a `Reference.reference`, a `Bundle.entry.request.url` and a
 *   `Bundle.entry.response.location`, recorded as medical record numbers. The same id gets the same
 *   replacement throughout one call, so every reference still resolves. Under a policy that withholds
 *   that category (Safe Harbor) the replacement is a per-call sequence number not derived from the id
 *   (`DEID_IDENTIFIER_SUBSTITUTED`); under `pseudonymize` or `hash` it is the keyed surrogate, so
 *   documents keyed alike link; under any other transform the id is removed. The structure around an
 *   id is kept (`#`, the resource type, the `urn:uuid:` / `urn:oid:` scheme, a server base one of the
 *   input's own `fullUrl`s names) and a `/_history/` version suffix is dropped. A literal the pass cannot
 *   read, and an absolute reference to a server no `fullUrl` in the input names, is removed.
 * - **Contained resources and `Bundle` entries** are walked, re-deriving each resource's role at its own
 *   `resourceType`; **clinical resources** (`Observation`, `Condition`, …) are otherwise **retained
 *   untouched** (the over-scrub guard): their codes, values, units, and statuses survive byte-identical.
 *
 * **Fail closed** governs the person sweep, the datatype sweep and the frontier: a bare unrecognized
 * string at a person resource's top level is blocked (an open-ended allow-list can never satisfy Safe
 * Harbor category (R)), every extension value is blocked, primitive-level `_`-sibling extensions are
 * dropped by the applier (the side-channel the structural walk cannot otherwise reach), and a swept
 * `Address` the pass cannot read faithfully (a `postalCode` that is not a whole zip code, an
 * unexpected JSON shape at a part Safe Harbor would let it keep) is removed **whole** rather than
 * partly retained. At an element name R4 **types** as one of the two datatypes (`name`, `address`, a
 * choice-type `locationAddress`, an open `valueAddress` / `valueHumanName`, the `HumanName` arms of
 * the `defaultValue[x]` / `fixed[x]` / `pattern[x]` choices) **any** complex the
 * classifier cannot pin down is blocked whole - a text-only representation with no part to key on, one
 * carrying a property R4 does not define beside a `family` or a `line`, and equally one whose every
 * property is foreign to both datatypes - because the standard promised a name or an address there and
 * the pass could not read the one it was given. Exactly two conformant R4 backbones share one of those
 * element names (`MedicinalProduct.name`, `SubstanceSpecification.name`) and both are excluded
 * positively, by the property R4 makes `1..1` on each plus that backbone's own closed property set. A
 * contact's name is removed and recorded whatever shape it arrives in: a string where R4 types a
 * `HumanName` (`Organization.contact.name`, `InsurancePlan.contact.name`) is blocked, and the string R4
 * types at a `ContactDetail`'s `name` (the individual to contact) is removed as a name. The
 * honesty line is unchanged: the output is **"Safe-Harbor-transformed per the configured policy"**,
 * never "de-identified".
 *
 * **Primitive formats.** Every primitive the pass keeps is checked against the format the R4
 * definitions give its type (the pattern of a `code`, an `id`, a date kind, a `time`, a uri kind, an
 * `oid`, a `uuid`, a `base64Binary`, a number kind and a `boolean`, and the range of an integer
 * kind), and a `code` at an element R4 binds, required, to a value set it defines against that set's
 * codes; a value that does not fit is blocked whole. A format stops only what it rules out: a name
 * that fits a `code`, an `id` or a `uri` is kept and counted as unexamined. An extension's `url` is
 * kept verbatim when it fits the `uri` format.
 *
 * **Known limitations.** Extension values are block-only (no profile-aware retention, a
 * `us-core-*` demographic extension is dropped, not kept), with one opt-in exception: under
 * `keepPatientAnimal` the coded species, breed and gender status of the `patient-animal` extension
 * are kept.
 * Resource ids are replaced and the reference wiring is kept, with what that does not reach stated:
 * the server base of a `fullUrl`, and of an absolute reference to it, is kept verbatim; and an id
 * written anywhere else (`meta.versionId`, `meta.source`, `Bundle.link.url`, any other uri) that fits the format R4 gives its type is passed through and counted as unexamined. Under the Safe
 * Harbor default the stand-ins are per call, so the same resource transformed in two calls gets two
 * unrelated ids; linkage across calls needs a keyed policy, which does not claim Safe Harbor.
 * Free text is blocked, not retained. A `note` (`Annotation` text, author and time, as one unit), a
 * `contentString` and an uncoded `valueString` are free-text loci: removed and recorded as
 * `DEID_FREETEXT_BLOCKED` unless a consumer-supplied redactor returns its own text for them. The
 * rendered narrative `text.div` is blocked at any depth, with no redactor. A coded or typed result
 * (`valueQuantity`, `valueCodeableConcept`, `valueDateTime`) is kept (the over-scrub guard).
 **Display text beside a code is removed.** Every `Coding.display` and `CodeableConcept.text`,
 * wherever R4 types one, is removed with a `DEID_DISPLAY_TEXT_REMOVED` row that carries no value, and
 * the code beside it is kept: such text is typed by a person or copied from a local code list. With
 * `keepDisplayText`, under a policy not named `safe-harbor`, each one is kept and recorded
 * `DEID_DISPLAY_TEXT_RETAINED`. One left in the output refuses the run with `DEID_OUTPUT_INVALID`.
 * Five surfaces the datatype sweep deliberately does **not** reach. Three because no datatype types a
 * person at the position: a **`ContactPoint` outside a person resource** (widening to telecom would put
 * a payer's own switchboard number in scope, which the sibling adapters keep); an **organisation's own
 * `name`**, a plain string and not a `HumanName`; and the **individual's employer carried as a separate
 * `Organization` resource**, which would need a cross-resource role derivation R4 types nowhere (the
 * `Reference.display` naming it is blocked either way). The fourth is the stated cost of the closed,
 * shape-read classification: a name or an address carrying a property R4 does not define, **or**
 * carrying its only marker at a value shape R4 does not give that marker, at an element name R4 does
 * not type as one of the two datatypes, because there that same evidence is routinely a conformant
 * structural element (`{ prefix: "1." }` is a `RequestGroup.action`) and blocking it would destroy
 * content no re-run restores. At a **typed** element name neither half is a residual, because the
 * fail-closed rule above blocks whatever the classifier declined. The fifth is the scope of the sweep
 * itself: **inside** a person resource it does not
 * run, because the demographic map has already decided `name` / `telecom` / `photo` / `address` there,
 * so a `HumanName` or an `Address` at a person-resource property that map does not list is passed
 * through and counted as unexamined - the same bytes an `Organization` would have had removed.
 *
 * **Transform labels, opt-in.** With `transformLabels: true` the output says, inside the FHIR, what
 * the pass did: each resource it changed carries the `meta.security` coding `REDACTED` from the v3
 * `ObservationValue` code system, and an element R4 requires that it removed carries the Data Absent
 * Reason `masked` in its place, so the resource keeps its required elements. A contained resource is
 * never labeled (R4 `dom-5`); its container is. The label says that some content was filtered out,
 * never that the resource is de-identified. Off by default.
 *
 * **Embedded content, opt-in.** An `Attachment.data`, an `Attachment.url`, a `Binary.data`, a
 * `Signature.data` and every other `base64Binary` outside an extension can hold a whole document (a
 * scanned form, a PDF, a C-CDA) that the pass does not read, so each is removed by default with a
 * blocked row that carries no value. `keepEmbeddedContent` names the kinds to keep
 * ({@link FHIR_EMBEDDED_CONTENT_KINDS}); each kept element is kept unread and recorded as
 * `DEID_EMBEDDED_CONTENT_RETAINED`. An extension's value stays blocked whatever its type.
 *
 * **Device identifiers.** On a `Device`, the `serialNumber`, `lotNumber`, `distinctIdentifier`, every
 * `identifier` value (but a Social Security number's) and the UDI carrier's `deviceIdentifier`,
 * `carrierHRF` and `carrierAIDC` are category (M), device identifiers and serial numbers. Both presets
 * remove each with a row that carries no value, and keeping embedded content does not keep a
 * `carrierAIDC`. The device's name, model, type and status are kept.
 *
 * **Animal patients, opt-in.** With `keepPatientAnimal: true` a `Patient`'s `patient-animal`
 * extension keeps the coded `valueCodeableConcept` of its `species`, `breed` and `genderStatus`
 * sub-extensions. Only that exact URL and those three parts: a look-alike URL, another sub-extension,
 * a `valueString` and the concept's free `text` are blocked as every extension value is, and each
 * coding's `display` is display text, removed unless `keepDisplayText` is set. Off by default.
 *
 * @packageDocumentation
 * @module @cosyte/deid/fhir
 */

import {
  FATAL_CODES as FHIR_FATAL_CODES,
  parseResource,
  serializeResource,
  type FhirComplex,
  type FhirIssue,
} from "@cosyte/fhir";

import { assertOptionsObject, deidentify, type DeidOptions } from "../deidentify.js";
import { type DeidManifestEntry } from "../manifest.js";
import { knownCodes, readOrRefuse } from "../peer-error.js";
import { type UnexaminedResidual } from "../residual.js";
import { applyFhir } from "./apply.js";
import { type FhirEmbeddedContentKind } from "./embedded-content.js";
import { assertNoFhirDisplayText } from "./display-text.js";
import { extractFhirLoci } from "./extract.js";
import { FHIR_DATA_ABSENT_REASON, FHIR_TRANSFORMED_SECURITY_LABEL } from "./transform-labels.js";

/**
 * The result of de-identifying a FHIR resource: the transformed resource model plus the core's
 * value-free manifest of every category acted on and every locus blocked.
 *
 * @example
 * ```ts
 * import { parseResource } from "@cosyte/fhir";
 * import { deidentifyFhir } from "@cosyte/deid/fhir";
 * import { createDeidContext } from "@cosyte/deid";
 *
 * const { resource } = parseResource(json);
 * const result: FhirDeidResult = deidentifyFhir(resource, {
 *   context: createDeidContext({ key: process.env.DEID_KEY! }),
 * });
 * result.manifest; // value-free audit: category + locus, never a value
 * ```
 */
export interface FhirDeidResult {
  /** The de-identified resource: a fresh, independent `FhirComplex`; the input is never mutated. */
  readonly document: FhirComplex;
  /** The value-free audit of every action, in locus order (never a value, never a key). */
  readonly manifest: readonly DeidManifestEntry[];
  /**
   * The manifest's **second list**: every value-bearing position this pass handed through that **no
   * locus rule named**, counted and located. In FHIR that is largely the clinical resources' codes,
   * units and statuses, which no rule here examines. An empty list is a **measured zero**, not a
   * silence.
   */
  readonly unexaminedResiduals: readonly UnexaminedResidual[];
}

/**
 * Options for {@link deidentifyFhir} and {@link deidentifyFhirJson}: the core's
 * {@link "@cosyte/deid".DeidOptions} plus the FHIR-only `transformLabels`, `keepPatientAnimal` and
 * `keepEmbeddedContent`.
 *
 * @example
 * ```ts
 * import { deidentifyFhirJson, type FhirDeidOptions } from "@cosyte/deid/fhir";
 *
 * const options: FhirDeidOptions = { transformLabels: true };
 * const { json } = deidentifyFhirJson('{"resourceType":"Patient","name":[{"family":"ZZ"}]}', options);
 * ```
 */
export interface FhirDeidOptions extends DeidOptions {
  /**
   * Mark the output as transformed, inside the FHIR. Each resource the pass changed gets the
   * `meta.security` coding {@link FHIR_TRANSFORMED_SECURITY_LABEL} (`REDACTED`), and an element R4
   * requires that the pass removed gets the Data Absent Reason {@link FHIR_DATA_ABSENT_REASON}
   * (`masked`) in its place. A contained resource is never labeled; its container is. The label
   * claims that some content was filtered out, not that the resource is de-identified. Off by
   * default, so the output is unchanged unless a caller asks.
   */
  readonly transformLabels?: boolean;
  /**
   * Keep the species, breed and gender status of an animal patient, from the R4 `patient-animal`
   * extension ({@link FHIR_PATIENT_ANIMAL_URL}, matched exactly) on a `Patient`. Only the
   * `valueCodeableConcept` of the `species`, `breed` and `genderStatus` sub-extensions is kept, as
   * codes; the concept's `text`, any other `value[x]`, any other sub-extension and every other
   * extension stay blocked. The kept codes are counted as unexamined residuals. Off by default, so the
   * output is unchanged unless a caller asks. See {@link FhirExtractOptions}.
   */
  readonly keepPatientAnimal?: boolean;
  /**
   * The issues `parseResource` returned beside the resource, so that each `_`-sibling the reader
   * dropped for being written beside an element that is not a primitive gets a blocked row
   * (`Observation._code`), with no value, and so does each key of a primitive's `_`-sibling the
   * reader dropped for not modelling it (`Patient._birthDate.extension`, for an `extension` given as
   * one object). {@link deidentifyFhirJson} passes them itself. See {@link FhirExtractOptions}.
   */
  readonly parseIssues?: readonly FhirIssue[];
  /**
   * The kinds of embedded content to keep, from {@link FHIR_EMBEDDED_CONTENT_KINDS}. Content the pass
   * does not read (an `Attachment.data`, an `Attachment.url`, a `Binary.data`, a `Signature.data`, any
   * other `base64Binary` outside an extension) can hold a whole document, so it is removed by default,
   * with a blocked row that carries no value. A kind named here is kept as it arrived, unread, and each
   * kept element gets a `DEID_EMBEDDED_CONTENT_RETAINED` row at its locus. Name a kind only for content
   * you know carries nothing that identifies a person. Empty by default. See {@link FhirExtractOptions}.
   */
  readonly keepEmbeddedContent?: readonly FhirEmbeddedContentKind[];
}

/**
 * De-identify a parsed FHIR resource (or `Bundle`) under a policy (Safe Harbor by default). PHI is
 * located structurally from the `@cosyte/fhir` model: the person-resource demographics, every
 * `HumanName` and `Address` by its datatype wherever the graph carries it **outside** a person
 * resource, and the universal identifier / date / narrative / extension / reference vectors; the
 * input resource is never mutated (the immutable model is rebuilt into a fresh tree). The surfaces
 * this does not reach are stated rather than implied: see this module's own **Known limitations**
 * above, and `docs-content/limitations.md` for the shipped enumeration.
 *
 * The output is **"Safe-Harbor-transformed per the configured policy"**: it is not certified
 * de-identified, and Expert Determination is not rendered.
 *
 * @param resource - The parsed FHIR resource to de-identify (`parseResource(json).resource`).
 * @param options - The policy and (for keyed transforms, identifier pseudonymization) the key context.
 *   A keyed transform with no context is a fatal `DEID_NO_KEY`, never an unkeyed fallback.
 *   `transformLabels` writes the transform labels and `keepPatientAnimal` keeps an animal patient's
 *   species, breed and gender status (see {@link FhirDeidOptions}).
 * @returns The de-identified resource and the value-free manifest.
 * @throws {@link "@cosyte/deid".DeidError} `DEID_NO_KEY` when a keyed transform is required for a
 *   category present in the resource but no key context was supplied; `DEID_POLICY_INVALID` when
 *   `keepDisplayText` is set under a policy named `safe-harbor`; `DEID_OUTPUT_INVALID` when a
 *   `Coding.display` or `CodeableConcept.text` is left in the output and `keepDisplayText` is not set.
 * @example
 * ```ts
 * import { parseResource, serializeResource } from "@cosyte/fhir";
 * import { deidentifyFhir } from "@cosyte/deid/fhir";
 * import { createDeidContext } from "@cosyte/deid";
 *
 * const context = createDeidContext({ key: process.env.DEID_KEY! });
 * const { resource } = parseResource(json);
 * const { document, manifest } = deidentifyFhir(resource, { context });
 * serializeResource(document); // transformed FHIR JSON
 * ```
 */
export function deidentifyFhir(
  resource: FhirComplex,
  options: FhirDeidOptions = {},
): FhirDeidResult {
  assertOptionsObject(options);
  const { loci, coords, unexaminedResiduals } = extractFhirLoci(resource, {
    keepPatientAnimal: options.keepPatientAnimal === true,
    // Stryker disable next-line ArrayDeclaration: an issue that is not a misplaced sibling is passed over, so a filled default records the same nothing
    parseIssues: options.parseIssues ?? [],
    // Stryker disable next-line ArrayDeclaration: a filled default holds no kind, so it keeps the same nothing
    keepEmbeddedContent: options.keepEmbeddedContent ?? [],
    keepDisplayText: options.keepDisplayText === true,
  });
  const { document, manifest } = deidentify({ loci }, options);
  const deidentified = applyFhir(resource, document.loci, coords, {
    transformLabels: options.transformLabels === true,
  });
  // No display text beside a code may be left unless the caller kept it on purpose.
  if (options.keepDisplayText !== true) assertNoFhirDisplayText(deidentified);
  return { document: deidentified, manifest, unexaminedResiduals };
}

/**
 * Convenience: parse raw FHIR JSON, de-identify it, and return the transformed resource, the serialized
 * de-identified JSON, and the value-free manifest in one call. The parse warnings are read for one
 * thing: each `_`-sibling the reader dropped for being written beside an element that is not a
 * primitive, and each key of a primitive's `_`-sibling it dropped for not modelling it, gets a
 * blocked row ({@link FhirDeidOptions.parseIssues}). They are not returned; call `parseResource`
 * directly if you need them.
 *
 * @param json - Raw FHIR JSON text.
 * @param options - The policy and key context (see {@link deidentifyFhir}).
 * @returns The transformed resource, its serialized JSON, and the value-free manifest.
 * @throws {@link "@cosyte/deid".DeidError} `DEID_INPUT_UNPARSEABLE` when `parseResource` refuses
 *   the text. Its own error is never passed on: the parser's code is on `parserCode`.
 * @example
 * ```ts
 * import { deidentifyFhirJson } from "@cosyte/deid/fhir";
 * import { createDeidContext } from "@cosyte/deid";
 *
 * const { json, manifest } = deidentifyFhirJson(input, {
 *   context: createDeidContext({ key: process.env.DEID_KEY! }),
 * });
 * ```
 */
export function deidentifyFhirJson(
  json: string,
  options: FhirDeidOptions = {},
): FhirDeidResult & { readonly json: string } {
  assertOptionsObject(options);
  const { resource, issues } = readOrRefuse("fhir", FHIR_PARSE_CODES, () => parseResource(json));
  const result = deidentifyFhir(resource, { ...options, parseIssues: issues });
  return { ...result, json: serializeResource(result.document) };
}

/** Every code a `FhirCodecError` can carry. */
const FHIR_PARSE_CODES: ReadonlySet<string> = knownCodes(FHIR_FATAL_CODES);

export {
  PERSON_RESOURCE_TYPES,
  FHIR_DEMOGRAPHIC_ELEMENTS,
  RECOGNIZED_PERSON_ELEMENTS,
  categoryForIdentifierSystem,
  isFhirDateValue,
  type FhirDemographicMode,
} from "./locus-map.js";
export { classifyFhirPersonalDatatype, type FhirPersonalDatatype } from "./datatype.js";
export {
  extractFhirLoci,
  FHIR_PATIENT_ANIMAL_URL,
  type FhirExtractOptions,
  type FhirCoord,
  type FhirExtraction,
  type FhirEditKind,
} from "./extract.js";
export { applyFhir, type FhirApplyOptions } from "./apply.js";
export { FHIR_EMBEDDED_CONTENT_KINDS, type FhirEmbeddedContentKind } from "./embedded-content.js";
export { FHIR_DATA_ABSENT_REASON, FHIR_TRANSFORMED_SECURITY_LABEL };
export { type UnexaminedResidual } from "../residual.js";
export { SAFE_HARBOR_CATEGORIES, type SafeHarborCategory } from "../categories.js";
