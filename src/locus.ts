/**
 * The **format-agnostic locus model**: the abstraction the de-id core operates on before any parser
 * is wired. A *locus* is a structurally-located candidate value: **where** it lives (a format-neutral
 * path such as `"PID-5"`, `"recordTarget/patientRole/id"`, `"(0010,0010)"`), **what** kind of value it
 * is, and, when the caller can classify it, which Safe Harbor **category** it belongs to.
 *
 * Per-format locus maps produce these loci from a parsed model. The core is tested against this
 * generic shape directly, so the policy/transform/fail-closed core is independently shippable.
 *
 * @packageDocumentation
 */

import type { SafeHarborCategory } from "./categories.js";
import type { RetainedLocusClass, RetainedLocusPart } from "./retention.js";

/**
 * The kind of value at a locus: drives which generalization applies and whether the engine must
 * fail closed. `clinical` is the over-scrub guard: a clinical value (a lab result, a dose, a code, a
 * status) is **not** an identifier and must survive untouched.
 *
 * @example
 * ```ts
 * import { type LocusKind } from "@cosyte/deid";
 *
 * const kind: LocusKind = "identifier";
 * ```
 */
export type LocusKind = "identifier" | "date" | "age" | "zip" | "freetext" | "clinical" | "unknown";

/**
 * A single structurally-located candidate value. `category` is omitted when the caller cannot classify
 * the locus: an unclassified PHI-bearing locus is treated as catch-all (R) and **fails closed**.
 *
 * @example
 * ```ts
 * import { type GenericLocus, SAFE_HARBOR_CATEGORIES } from "@cosyte/deid";
 *
 * const locus: GenericLocus = {
 *   path: "PID-5",
 *   kind: "identifier",
 *   category: SAFE_HARBOR_CATEGORIES.NAMES,
 *   value: "SENTINEL_NAME_01",
 * };
 * ```
 */
export interface GenericLocus {
  /** The format-neutral path to the value. Recorded in the manifest; **never** a value. */
  readonly path: string;
  /** The kind of value at this locus. */
  readonly kind: LocusKind;
  /** The Safe Harbor category, when known. Omit to force fail-closed handling as category (R). */
  readonly category?: SafeHarborCategory;
  /**
   * The **retention class** this locus belongs to, when an adapter can name one. It is a *proposal*,
   * never a decision: the engine keeps the value only if the configured options **also** list this
   * class, **and** the resolved category is one a limited data set may carry at all. Both keys are
   * required, so an adapter cannot retain anything on its own and a stale marker cannot leak a value.
   *
   * Absent (the default) the locus takes its normal policy transform. This is **not** the over-scrub
   * guard: a `clinical` locus is not an identifier and is retained without a manifest row, whereas a
   * locus marked here **is** identifying and is always recorded when it is kept.
   */
  readonly retention?: RetainedLocusClass;
  /**
   * The **named part** of an otherwise-excluded category this locus carries, present only where the
   * regulation's exclusion is **partial**. §164.514(e)(2)(ii) is the one such clause: it removes
   * postal address information "other than town or city, State, and zip code", so a locus addressing
   * one of those three parts is marked here and the rest of the address is not marked at all.
   *
   * Like {@link retention} it is a *proposal*: the engine keeps the value only if the options list
   * the class **and** {@link isRetainablePart} accepts the class, the resolved category and this
   * part together. It is the **only** route past the never-retainable category guard, and it does
   * not widen that guard: `GEOGRAPHIC` remains a category no profile may retain whole.
   *
   * **An adapter that sets this must address ONE part**, at its own structural locus (a component,
   * not the whole address), because the engine keeps exactly what the locus carries. Marking a whole
   * address with a part name would keep the whole address, which is the failure this field exists to
   * make impossible to reach by accident rather than one it can detect.
   */
  readonly retainedPart?: RetainedLocusPart;
  /**
   * The **role code** an adapter classified a *party* on, present **only** at a locus that records a
   * party whose role places it **outside** §164.514(b)(2)(i)'s scope clause and whose name and
   * identifiers the pass therefore left in place. The engine records the code in the manifest at this
   * locus (`DEID_PARTY_ROLE_RETAINED`) and writes nothing back, so a retention that used to be silent
   * can be audited.
   *
   * It is a **code, never a value**: an adapter sets it from its own committed role table (see
   * `classifyPartyRole`), and a locus carrying it must carry an empty {@link value}: a party-role
   * record has no value to hand anywhere. A non-empty one **fails closed** (blocked) rather than being
   * retained, so this marker can never become a route for passing an identifier through.
   */
  readonly partyRole?: string;
  /**
   * `true` at a locus that records **embedded content kept on the caller's opt-in**: content the
   * adapter does not read (a FHIR `Attachment.data`, say), which it removes by default and kept here
   * because the caller named that kind of element. The engine records the row at this locus
   * (`DEID_EMBEDDED_CONTENT_RETAINED`, category (R)) and writes nothing back.
   *
   * Like {@link partyRole} it is a record, never a value: a locus carrying it must carry an empty
   * {@link value}. A non-empty one **fails closed** (blocked) rather than being kept, so this marker can
   * never become a route for passing a value through.
   */
  readonly embeddedContentKept?: boolean;
  /**
   * `true` at a locus that holds **display text beside a code**: a FHIR `Coding.display` or
   * `CodeableConcept.text`, an HL7 v2 coded element's text component, a C-CDA `<originalText>` text or
   * `displayName`. The engine removes it and records `DEID_DISPLAY_TEXT_REMOVED`, whatever the policy
   * assigns its category, unless the options set `keepDisplayText`: then it is kept as it arrived and
   * recorded `DEID_DISPLAY_TEXT_RETAINED`. Either way the row carries no value.
   */
  readonly displayText?: boolean;
  /**
   * `true` when this `date` locus is a **date of birth**. §164.514(b)(2)(i)(C) lets a date keep its
   * year, except a year indicative of an age over 89. So when the configured transform generalizes
   * the date to its year and that year is **90 or more years before the year of the call**, the year
   * is removed instead of kept, and the manifest records `DEID_CATEGORY_GENERALIZED` rather than a
   * residual. The comparison is by year alone, so a person who may already be 90 is aggregated.
   *
   * Absent (the default) a date keeps its year however old it is. The format adapters set it on the
   * birth dates they locate; a caller building loci by hand sets it on its own.
   */
  readonly dateOfBirth?: boolean;
  /**
   * The **unit** of an `age` locus whose value is a **number held in a field that holds a number**: an
   * HL7 v2 `NM` result, a FHIR `Quantity.value`, a CDA `PQ` `@value`. The unit is the document's own
   * (`"a"`, `"mo"`, `"wk"`, `"d"`, a spelled-out `"years"`), and `""` when the document gives none,
   * which is read as years.
   *
   * Present, it changes what the `generalize` transform writes. The `"90+"` category cannot be written
   * into a number, so an age over 89 (measured in years after reading the unit) is **removed** and
   * recorded as `DEID_CATEGORY_GENERALIZED`; an age of 89 or under is kept **exactly as written**, with
   * the disposition `retained` and the code `DEID_RESIDUAL_RETAINED`; an age whose value or unit cannot be read is blocked. Under `date-shift`
   * the age is kept and recorded as a residual: a shift keeps every interval, and an age is one.
   *
   * Absent (the default) an `age` locus takes the `"90+"` generalization as before. The format
   * adapters set it on the ages they locate; a caller building loci by hand sets it on its own.
   */
  readonly ageUnit?: string;
  /**
   * `true` when the value is an identifier **other positions of the same document point at**: a FHIR
   * resource's logical `id`, or the id part of a `fullUrl` or a reference to one. Removing it would cut
   * every link to it, so the engine writes a replacement instead, the same one for the same value
   * throughout the call:
   *
   * - under `redact` or `block` (the Safe Harbor default for its category), a **stand-in**: a sequence
   *   number counted from 1 in the order the distinct values are first met in the call, never computed
   *   from the value, recorded as `DEID_IDENTIFIER_SUBSTITUTED`;
   * - under `pseudonymize` or `hash`, the **keyed surrogate** that transform computes, recorded as it
   *   always is and flagged `reidentificationCode`.
   *
   * Either replacement keeps the value's shape: a UUID becomes a UUID, an OID an OID under `2.25`, and
   * anything else a plain token. Under any other transform the locus is blocked. Absent (the default)
   * the locus takes its policy transform exactly as before. The FHIR adapter sets it; a caller building
   * loci by hand sets it on its own.
   */
  readonly referencedId?: boolean;
  /**
   * The **most characters the position may hold**, when the format bounds it: an X12 element's
   * maximum length, for example. Present, it bounds every value the engine writes there:
   *
   * - a **keyed surrogate** (`pseudonymize`, `hash`) longer than this is cut to its first `maxLength`
   *   characters of lowercase hex, 4 bits each, when that keeps at least 80 bits (20 characters). A
   *   position shorter than 20 characters cannot carry a surrogate that links safely, so the value is
   *   **blocked** instead (removed, recorded as `DEID_LOCUS_BLOCKED`). A referenced identifier whose
   *   surrogate in its own shape (a UUID, an OID) does not fit is written as the cut hex digest;
   * - a **stand-in** that does not fit in its shape is written as its bare sequence number;
   * - any **other** value the engine writes that is longer than this is blocked.
   *
   * A value kept exactly as it arrived is not checked. A value that is not a whole number of zero or
   * more is read as `0`, so every value written there is blocked. Absent (the default) nothing is
   * bounded, exactly as before. The X12 adapter sets it; a caller building loci by hand sets it on
   * its own.
   */
  readonly maxLength?: number;
  /** The value at the locus. Consumed by the engine, never copied into the manifest. */
  readonly value: string;
}

/**
 * The shape of every display-text locus an adapter emits: no value is handed on, since the engine
 * removes or keeps the text without reading it, and the kind is the catch-all.
 *
 * @internal
 */
export const DISPLAY_TEXT_LOCUS = Object.freeze({
  kind: "unknown",
  displayText: true,
  value: "",
} as const);

/**
 * The format-agnostic input model: a flat list of located candidate values. A per-format adapter
 * produces this from a parsed HL7 / C-CDA / FHIR / X12 / NCPDP / DICOM model.
 *
 * @example
 * ```ts
 * import { type LocusModel } from "@cosyte/deid";
 *
 * const model: LocusModel = { loci: [{ path: "PID-3", kind: "identifier", value: "X" }] };
 * ```
 */
export interface LocusModel {
  /** The located candidate values to de-identify. */
  readonly loci: readonly GenericLocus[];
}

/**
 * The transformed value of a locus after a de-id pass: the reduced/surrogate `value`, or `null` when
 * the value was removed or blocked (fail-closed). Carries no secret and no original value.
 *
 * @example
 * ```ts
 * import { type TransformedLocus } from "@cosyte/deid";
 *
 * const t: TransformedLocus = { path: "PID-3", kind: "identifier", value: null, disposition: "removed" };
 * ```
 */
export interface TransformedLocus {
  /** The format-neutral path (unchanged from input). */
  readonly path: string;
  /** The kind of value at this locus (unchanged from input). */
  readonly kind: LocusKind;
  /** The transformed value, or `null` when removed / blocked. */
  readonly value: string | null;
  /** What happened to the value. */
  readonly disposition: "transformed" | "removed" | "blocked" | "retained";
}

/**
 * The transformed document: the same loci with de-identified values. Format-specific documents
 * replace this `unknown`-shaped placeholder; the core returns this generic shape.
 *
 * @example
 * ```ts
 * import { type DeidDocument } from "@cosyte/deid";
 *
 * const doc: DeidDocument = { loci: [] };
 * ```
 */
export interface DeidDocument {
  /** The transformed loci. */
  readonly loci: readonly TransformedLocus[];
}
