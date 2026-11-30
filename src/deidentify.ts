/**
 * The de-identification **engine**: applies a policy's per-category transforms across a
 * format-agnostic {@link LocusModel}, **failing closed** on anything it cannot confidently handle, and
 * returns the transformed document plus a **value-free manifest**.
 *
 * The reflex is the inverse of a parser's Postel's-Law liberality: an unrecognized structure, an
 * un-locatable identifier, an uncertain field, or a free-text blob is **blocked** (value withheld),
 * never passed through as safe. Clinical values are the mirror guard: a locus marked `clinical` is
 * **retained untouched**, so the engine never degenerates into a blanket-blanking "safe but useless"
 * scrubber.
 *
 * The result is labelled **"Safe-Harbor-transformed per the configured policy"**, never
 * "de-identified", and never a claim that the output meets a regulation: that determination is
 * always the consumer's. Expert Determination is not rendered here.
 *
 * @packageDocumentation
 */

import { SAFE_HARBOR_CATEGORIES, type SafeHarborCategory } from "./categories.js";
import {
  DeidError,
  DEID_DISPOSITION_CODES,
  FATAL_CODES,
  type DeidDispositionCode,
} from "./codes.js";
import { type DeidContext } from "./context.js";
import type { DeidDocument, GenericLocus, TransformedLocus } from "./locus.js";
import { ManifestBuilder, type DeidManifestEntry, type DeidResult } from "./manifest.js";
import { resolvePolicy, type DeidPolicy, type TransformName } from "./policy.js";
import type { FreeTextRedactor } from "./redactor.js";
import { declaredMaxLength, fitKeyedSurrogate } from "./field-length.js";
import { keyedInShape, ReferencedIdStandIns } from "./referenced-id.js";
import {
  assertRetentionContract,
  isRetainableCategory,
  isRetainablePart,
  retains,
  type RetainedLocusClass,
} from "./retention.js";
import {
  dateShift,
  generalizeAge,
  generalizeDate,
  generalizeZip,
  keyedHash,
  pseudonymize,
  type GeneralizeOutcome,
} from "./transforms/index.js";
import { ageInYears, birthYearShowsAgeOver89 } from "./transforms/generalize.js";

/**
 * Options for {@link deidentify}.
 *
 * @example
 * ```ts
 * import { type DeidOptions, createDeidContext } from "@cosyte/deid";
 *
 * const context = createDeidContext({ key: process.env.DEID_KEY! });
 * const opts: DeidOptions = { policy: "safe-harbor", context };
 * ```
 */
export interface DeidOptions {
  /** The policy to apply. Defaults to the built-in Safe Harbor policy. */
  readonly policy?: DeidPolicy | "safe-harbor";
  /**
   * The **retention classes** the configured profile permits: the named groups of identifying loci a
   * format adapter may pass through unchanged (each one still recorded as a residual). Build this
   * with {@link profileOptions} rather than by hand; the widen-never-narrow contract on a derived
   * profile is what keeps a site preset from adding one.
   *
   * **Absent or empty retains nothing**, so a bare options bag gets the strict treatment.
   */
  readonly retainedLoci?: readonly RetainedLocusClass[];
  /** The context carrying the consumer's key, required only when the policy uses a keyed transform. */
  readonly context?: DeidContext;
  /**
   * A **consumer-supplied** free-text redactor. When present, the engine invokes it
   * at each free-text locus instead of blocking, and records its output as **consumer-asserted**
   * (`DEID_FREETEXT_CONSUMER_REDACTED`). The library bundles **no** redactor. **Fail-closed contract:**
   * when this is omitted, or when the redactor throws or returns nothing, the free-text locus is
   * **blocked** (the safe default), never emitted un-redacted. A returned redaction is trusted as the
   * consumer's; the engine does not re-verify it and does not touch the structural PHI the adapters
   * remove. See {@link FreeTextRedactor}.
   */
  readonly redactor?: FreeTextRedactor;
  /**
   * Keep the **display text beside a code** as it arrived: a FHIR `Coding.display` and
   * `CodeableConcept.text`, the text components of an HL7 v2 coded element, and a C-CDA
   * `<originalText>` text and `displayName`. By default each one is removed, the code beside it is
   * kept, and the manifest records `DEID_DISPLAY_TEXT_REMOVED` at its position. With this set, each is
   * kept and recorded `DEID_DISPLAY_TEXT_RETAINED`, so the manifest shows every keep. Such text is
   * typed by a person or copied from a local code list and can carry a name, a date or a place, so set
   * it only for documents whose display text you know carries none.
   *
   * A policy named `safe-harbor` (the default) refuses it with `DEID_POLICY_INVALID`: name the policy
   * distinctly. It does not apply to DICOM, where Code Meaning and Long Code Value are always removed.
   */
  readonly keepDisplayText?: boolean;
}

/** The internal per-locus outcome: the transformed value/disposition and the manifest entry (if any). */
interface LocusOutcome {
  readonly value: string | null;
  readonly disposition: TransformedLocus["disposition"];
  readonly manifest?: Omit<DeidManifestEntry, "count" | "reidentificationCode">;
}

/** Build a fail-closed (blocked) outcome for a locus, recording the given disposition code. */
function blocked(
  path: string,
  category: SafeHarborCategory,
  code: DeidDispositionCode,
): LocusOutcome {
  return {
    value: null,
    disposition: "blocked",
    manifest: { category, transform: "block", locus: path, disposition: "blocked", code },
  };
}

/**
 * Build the outcome for a locus the configured profile's **retention set** keeps: the value passes
 * through unchanged, and the fact is **recorded** as a residual so it reaches the retained-quasi-
 * identifier inventory a determiner reads. An unclassified retained locus is recorded as the
 * catch-all (R), never as "nothing happened here".
 */
function retainedResidual(locus: GenericLocus, category: SafeHarborCategory): LocusOutcome {
  return {
    value: locus.value,
    disposition: "retained",
    manifest: {
      category,
      transform: "retain",
      locus: locus.path,
      disposition: "retained",
      code: DEID_DISPOSITION_CODES.DEID_RESIDUAL_RETAINED,
    },
  };
}

/**
 * Build the outcome for a **party-role record**: an adapter classified a party's role as **outside**
 * §164.514(b)(2)(i)'s scope clause, left that party's name and identifiers in place, and is recording
 * the role code it decided on at the party's own structural locus. Nothing is written back (the record
 * carries no value at all) and the row names the code, so a retention that used to be silent is
 * auditable.
 *
 * The category is (A) names: a party's identity is what the clause governs and what the pass left
 * alone. The code is `DEID_PARTY_ROLE_RETAINED`, deliberately not the residual code, so this row never
 * joins the determiner's retained-quasi-identifier inventory: an out-of-scope party is not a residual
 * of the individual's own identity.
 */
function partyRoleRetained(locus: GenericLocus, roleCode: string): LocusOutcome {
  return {
    value: locus.value,
    disposition: "retained",
    manifest: {
      category: SAFE_HARBOR_CATEGORIES.NAMES,
      transform: "retain",
      locus: locus.path,
      disposition: "retained",
      code: DEID_DISPOSITION_CODES.DEID_PARTY_ROLE_RETAINED,
      partyRole: roleCode,
    },
  };
}

/**
 * Build the outcome for an **embedded-content record**: an adapter kept content it does not read (a
 * FHIR `Attachment.data`, say) because the caller opted in for that kind of element, and records the
 * keep at the element's own locus. Nothing is written back (the record carries no value). The category
 * is the catch-all (R): the pass read nothing inside the content, so it established no category.
 */
function embeddedContentRetained(locus: GenericLocus): LocusOutcome {
  return {
    value: locus.value,
    disposition: "retained",
    manifest: {
      category: SAFE_HARBOR_CATEGORIES.OTHER_UNIQUE_ID,
      transform: "retain",
      locus: locus.path,
      disposition: "retained",
      code: DEID_DISPOSITION_CODES.DEID_EMBEDDED_CONTENT_RETAINED,
    },
  };
}

/**
 * Build the outcome for **display text beside a code** (a locus marked `displayText`): removed by
 * default and recorded `DEID_DISPLAY_TEXT_REMOVED`, or, when the caller set `keepDisplayText`, kept as it
 * arrived and recorded `DEID_DISPLAY_TEXT_RETAINED`. The category is the catch-all (R) either way: the
 * pass does not read the text, so it established no category.
 */
function displayTextOutcome(locus: GenericLocus, keep: boolean): LocusOutcome {
  const category = SAFE_HARBOR_CATEGORIES.OTHER_UNIQUE_ID;
  if (keep) {
    return {
      value: locus.value,
      disposition: "retained",
      manifest: {
        category,
        transform: "retain",
        locus: locus.path,
        disposition: "retained",
        code: DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_RETAINED,
      },
    };
  }
  return {
    value: null,
    disposition: "removed",
    manifest: {
      category,
      transform: "redact",
      locus: locus.path,
      disposition: "removed",
      code: DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_REMOVED,
    },
  };
}

/**
 * Refuse `keepDisplayText` under a policy carrying the reserved `safe-harbor` label: display text can
 * carry a name, a date or a place, and that label never keeps what it cannot read.
 *
 * @param policyName - The resolved policy's name.
 * @param keepDisplayText - The caller's option.
 * @throws {@link DeidError} `DEID_POLICY_INVALID` when both hold. The message names the option only.
 * @internal
 */
export function assertDisplayTextContract(
  policyName: string,
  keepDisplayText: boolean | undefined,
): void {
  if (policyName !== "safe-harbor" || keepDisplayText !== true) return;
  throw new DeidError(
    FATAL_CODES.DEID_POLICY_INVALID,
    'a policy carrying the reserved "safe-harbor" label must not keep display text: ' +
      '"keepDisplayText" keeps free text beside a code that Safe Harbor removes. Name the policy ' +
      "distinctly.",
  );
}

/** Choose the right generalization for a locus from its kind, then its category. `null` = can't. */
function generalizeLocus(
  locus: GenericLocus,
  category: SafeHarborCategory,
): GeneralizeOutcome | null {
  if (locus.kind === "date") {
    return generalizeDate(locus.value);
  }
  if (locus.kind === "age") {
    return generalizeAge(Number(locus.value));
  }
  if (locus.kind === "zip" || category === SAFE_HARBOR_CATEGORIES.GEOGRAPHIC) {
    return generalizeZip(locus.value);
  }
  if (category === SAFE_HARBOR_CATEGORIES.DATES) {
    return generalizeDate(locus.value);
  }
  return null;
}

/** Require a bound context for a keyed transform, or fail closed with the fatal DEID_NO_KEY. */
function requireContext(context: DeidContext | undefined, transform: TransformName): DeidContext {
  if (context === undefined) {
    throw new DeidError(
      FATAL_CODES.DEID_NO_KEY,
      `the "${transform}" transform is keyed but no key context was supplied`,
    );
  }
  return context;
}

/**
 * Build the outcome for a **date of birth whose year shows an age over 89**, or an age over 89 held as
 * a number: the value is removed rather than kept. §164.514(b)(2)(i)(C) aggregates such an age into a single category of 90 or older,
 * and none of the formats has a field beside the birth date to write that category into, so the
 * aggregate a recipient reads is the absence of the year. The manifest says so with
 * `DEID_CATEGORY_GENERALIZED`: nothing of the value remains, so it is never a residual.
 */
function birthYearAggregated(locus: GenericLocus, category: SafeHarborCategory): LocusOutcome {
  return {
    value: null,
    disposition: "removed",
    manifest: {
      category,
      transform: "generalize",
      locus: locus.path,
      disposition: "removed",
      code: DEID_DISPOSITION_CODES.DEID_CATEGORY_GENERALIZED,
    },
  };
}

/**
 * The outcome for an **age held as a number** (an `age` locus carrying an `ageUnit`), under the two
 * transforms that treat it differently from any other value, or `undefined` to let the ordinary
 * transform run.
 *
 * - `generalize`: the `"90+"` category cannot be written into a number, so an age over 89 is removed
 *   and recorded as generalized ({@link birthYearAggregated} is the same outcome for a birth year); an
 *   age of 89 or under is kept exactly as written ({@link keptAge}); an age it cannot read is blocked.
 * - `date-shift`: the age is kept ({@link keptAge}). A shift moves every date of a patient by
 *   one offset so intervals survive, and an age is an interval, so the shifted age is the age itself.
 */
function numericAgeOutcome(
  transform: TransformName,
  locus: GenericLocus,
  category: SafeHarborCategory,
  ageUnit: string,
): LocusOutcome | undefined {
  if (transform !== "generalize" && transform !== "date-shift") return undefined;
  const years = ageInYears(locus.value, ageUnit);
  if (years === null) {
    return blocked(locus.path, category, DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED);
  }
  if (transform === "date-shift") return keptAge(locus, category, transform);
  if (years > 89) return birthYearAggregated(locus, category);
  return keptAge(locus, category, transform);
}

/**
 * The outcome for an age held as a number that the pass **keeps exactly as written**, under either
 * transform that keeps one: the disposition is `retained`, because nothing about the value changed,
 * and the code is `DEID_RESIDUAL_RETAINED`, because a kept age is a residual a determiner reads. The
 * transform names which rule decided to keep it.
 */
function keptAge(
  locus: GenericLocus,
  category: SafeHarborCategory,
  transform: TransformName,
): LocusOutcome {
  return {
    value: locus.value,
    disposition: "retained",
    manifest: {
      category,
      transform,
      locus: locus.path,
      disposition: "retained",
      code: DEID_DISPOSITION_CODES.DEID_RESIDUAL_RETAINED,
    },
  };
}

/**
 * The outcome for a **referenced identifier** (a locus marked `referencedId`).
 *
 * - `redact` and `block` withhold the value. Removing it would cut every link to it, so a **stand-in**
 *   is written instead: the call's next sequence number, the same one for the same value throughout
 *   the call ({@link ReferencedIdStandIns}). It is not computed from the value, so it is not a keyed
 *   surrogate and the label contract has nothing to refuse.
 * - `pseudonymize` and `hash` write the keyed surrogate they always compute, laid out in the value's
 *   shape, and record it exactly as they record any other.
 * - Every other transform **blocks** it. None of them is a way to replace an identifier, and one of
 *   them, `date-shift`, would write a shifted value derived from an id that happens to look like a
 *   date, so the ordinary transform is never run here.
 */
function referencedIdOutcome(
  transform: TransformName,
  locus: GenericLocus,
  category: SafeHarborCategory,
  context: DeidContext | undefined,
  standIns: ReferencedIdStandIns,
): LocusOutcome {
  if (transform === "redact" || transform === "block") {
    return {
      value: standIns.standIn(locus.value, declaredMaxLength(locus)),
      disposition: "transformed",
      manifest: {
        category,
        transform,
        locus: locus.path,
        disposition: "transformed",
        code: DEID_DISPOSITION_CODES.DEID_IDENTIFIER_SUBSTITUTED,
      },
    };
  }
  if (transform === "pseudonymize" || transform === "hash") {
    const ctx = requireContext(context, transform);
    const digest =
      transform === "pseudonymize" ? pseudonymize(locus.value, ctx) : keyedHash(locus.value, ctx);
    const value = fitKeyedSurrogate(
      keyedInShape(digest, locus.value),
      digest,
      declaredMaxLength(locus),
    );
    if (value === null) {
      return blocked(locus.path, category, DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED);
    }
    return {
      value,
      disposition: "transformed",
      manifest: {
        category,
        transform,
        locus: locus.path,
        disposition: "transformed",
        code:
          transform === "pseudonymize"
            ? DEID_DISPOSITION_CODES.DEID_CATEGORY_PSEUDONYMIZED
            : DEID_DISPOSITION_CODES.DEID_CATEGORY_HASHED,
      },
    };
  }
  return blocked(locus.path, category, DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED);
}

/** Apply a policy transform to a classified, non-free-text locus. */
function applyTransform(
  transform: TransformName,
  locus: GenericLocus,
  category: SafeHarborCategory,
  context: DeidContext | undefined,
  referenceYear: number,
): LocusOutcome {
  if (locus.kind === "age" && locus.ageUnit !== undefined) {
    const outcome = numericAgeOutcome(transform, locus, category, locus.ageUnit);
    if (outcome !== undefined) return outcome;
  }
  switch (transform) {
    case "redact":
      return {
        value: null,
        disposition: "removed",
        manifest: {
          category,
          transform,
          locus: locus.path,
          disposition: "removed",
          code: DEID_DISPOSITION_CODES.DEID_CATEGORY_REMOVED,
        },
      };
    case "generalize": {
      const gen = generalizeLocus(locus, category);
      if (gen === null) {
        return blocked(locus.path, category, DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED);
      }
      // A date generalizes to its year; a date of birth whose year shows an age over 89 does not keep
      // even that. The marker is the adapter's: it sets it only on a `date` locus, whose kept value is
      // the four-digit year this compares.
      if (locus.dateOfBirth === true && birthYearShowsAgeOver89(gen.value, referenceYear)) {
        return birthYearAggregated(locus, category);
      }
      return {
        value: gen.value,
        disposition: "transformed",
        manifest: {
          category,
          transform,
          locus: locus.path,
          disposition: "transformed",
          code: gen.residual
            ? DEID_DISPOSITION_CODES.DEID_RESIDUAL_RETAINED
            : DEID_DISPOSITION_CODES.DEID_CATEGORY_GENERALIZED,
        },
      };
    }
    case "date-shift": {
      const shifted = dateShift(locus.value, requireContext(context, transform));
      if (shifted === null) {
        return blocked(locus.path, category, DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED);
      }
      return {
        value: shifted,
        disposition: "transformed",
        manifest: {
          category,
          transform,
          locus: locus.path,
          disposition: "transformed",
          code: DEID_DISPOSITION_CODES.DEID_CATEGORY_DATE_SHIFTED,
        },
      };
    }
    case "pseudonymize": {
      const digest = pseudonymize(locus.value, requireContext(context, transform));
      const value = fitKeyedSurrogate(digest, digest, declaredMaxLength(locus));
      if (value === null) {
        return blocked(locus.path, category, DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED);
      }
      return {
        value,
        disposition: "transformed",
        manifest: {
          category,
          transform,
          locus: locus.path,
          disposition: "transformed",
          code: DEID_DISPOSITION_CODES.DEID_CATEGORY_PSEUDONYMIZED,
        },
      };
    }
    case "hash": {
      const digest = keyedHash(locus.value, requireContext(context, transform));
      const value = fitKeyedSurrogate(digest, digest, declaredMaxLength(locus));
      if (value === null) {
        return blocked(locus.path, category, DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED);
      }
      return {
        value,
        disposition: "transformed",
        manifest: {
          category,
          transform,
          locus: locus.path,
          disposition: "transformed",
          code: DEID_DISPOSITION_CODES.DEID_CATEGORY_HASHED,
        },
      };
    }
    case "byo-redact":
    case "retain":
    case "block":
    default:
      // Neither `byo-redact` nor `retain` is a category transform: free-text redaction is driven by
      // the `redactor` option and retention by the profile's retention set, not by the policy map. If
      // a policy assigns either (or `block`, or anything unknown) to a category, fail closed (block).
      // `retain` in particular must never keep a value from here: reaching this arm means a policy
      // asked for it per-category, which is not how retention is decided.
      return blocked(locus.path, category, DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED);
  }
}

/**
 * Coerce an arbitrary redactor return into the redacted prose, or `null` to fail closed. A valid result
 * is an object carrying a string `text` (an empty string is a valid "all prose removed" redaction);
 * everything else (`null`, `undefined`, a non-object, or a missing/non-string `text`) is treated as
 * "the redactor returned nothing" and fails closed.
 */
function redactedProse(result: unknown): string | null {
  if (result === null || result === undefined || typeof result !== "object") {
    return null;
  }
  const text: unknown = (result as { text?: unknown }).text;
  return typeof text === "string" ? text : null;
}

/**
 * Handle a free-text locus. **Fail closed** by default: with no consumer redactor the prose is blocked.
 * With a BYO redactor, invoke it and treat a returned redaction as *consumer-asserted*, but still
 * fail closed if it throws or returns nothing, so a redactor failure never leaks free text.
 */
function handleFreeText(locus: GenericLocus, redactor: FreeTextRedactor | undefined): LocusOutcome {
  const category = locus.category ?? SAFE_HARBOR_CATEGORIES.OTHER_UNIQUE_ID;
  if (redactor === undefined) {
    return blocked(locus.path, category, DEID_DISPOSITION_CODES.DEID_FREETEXT_BLOCKED);
  }
  let prose: string | null;
  try {
    // Everything that touches the redactor's return, the call AND reading `.text` off it, is inside
    // the try, so even a throwing getter / hostile Proxy fails closed rather than crashing the pass.
    prose = redactedProse(
      redactor({
        text: locus.value,
        locus: locus.path,
        ...(locus.category !== undefined ? { category: locus.category } : {}),
      }),
    );
  } catch {
    // Fail closed: a throwing redactor never passes the free text through.
    return blocked(locus.path, category, DEID_DISPOSITION_CODES.DEID_FREETEXT_BLOCKED);
  }
  if (prose === null) {
    // Fail closed: the redactor returned nothing usable.
    return blocked(locus.path, category, DEID_DISPOSITION_CODES.DEID_FREETEXT_BLOCKED);
  }
  return {
    value: prose,
    disposition: "transformed",
    manifest: {
      category,
      transform: "byo-redact",
      locus: locus.path,
      disposition: "transformed",
      code: DEID_DISPOSITION_CODES.DEID_FREETEXT_CONSUMER_REDACTED,
    },
  };
}

/**
 * Hold an outcome to the length its locus declares ({@link GenericLocus.maxLength}): a value the
 * engine wrote that is longer than the position holds is blocked, whatever wrote it. A keyed
 * surrogate and a stand-in were already fitted where they were written; this is the guard that holds
 * for every other transform, and for them too should a fitting ever be missed. A value kept exactly
 * as it arrived is the document's own and is not checked.
 */
function withinDeclaredLength(outcome: LocusOutcome, locus: GenericLocus): LocusOutcome {
  const max = declaredMaxLength(locus);
  if (max === undefined || outcome.value === null || outcome.value === locus.value) return outcome;
  if (outcome.value.length <= max) return outcome;
  return blocked(
    locus.path,
    locus.category ?? SAFE_HARBOR_CATEGORIES.OTHER_UNIQUE_ID,
    DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED,
  );
}

/** Resolve a single locus to its outcome, applying the fail-closed rule. */
function handleLocus(
  locus: GenericLocus,
  policy: DeidPolicy,
  context: DeidContext | undefined,
  redactor: FreeTextRedactor | undefined,
  retainedLoci: readonly RetainedLocusClass[] | undefined,
  referenceYear: number,
  standIns: ReferencedIdStandIns,
  keepDisplayText: boolean,
): LocusOutcome {
  // Display text beside a code: removed, or kept on the caller's opt-in, and recorded either way.
  // Decided first, so no other marker or kind can route it past this rule.
  if (locus.displayText === true) {
    return displayTextOutcome(locus, keepDisplayText);
  }
  // Over-scrub guard: a clinical value is not an identifier, retain it untouched.
  if (locus.kind === "clinical") {
    return { value: locus.value, disposition: "retained" };
  }
  // Free text can carry any of the 18 categories in prose. Block by default; a bring-your-own
  // redactor may redact it in place, consumer-asserted, but a redactor failure still fails closed.
  if (locus.kind === "freetext") {
    return handleFreeText(locus, redactor);
  }
  // A PARTY-ROLE RECORD: the adapter's own role table established this party as outside the scope
  // clause, so its name and identifiers stay where they are and the role code is recorded here. The
  // record carries NO value, and a marked locus that carries one is refused rather than retained: that
  // is the one way this marker could otherwise become a route for passing an identifier through. It
  // sits after the free-text and clinical guards, so neither can be re-labelled into it.
  if (locus.partyRole !== undefined) {
    if (locus.value.length > 0) {
      return blocked(
        locus.path,
        locus.category ?? SAFE_HARBOR_CATEGORIES.OTHER_UNIQUE_ID,
        DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED,
      );
    }
    return partyRoleRetained(locus, locus.partyRole);
  }
  // An EMBEDDED-CONTENT RECORD: the caller opted in to keep content the adapter does not read, and
  // the adapter records the keep here. Like a party-role record it carries NO value, and a marked
  // locus that carries one is blocked rather than kept.
  if (locus.embeddedContentKept === true) {
    if (locus.value.length > 0) {
      return blocked(
        locus.path,
        SAFE_HARBOR_CATEGORIES.OTHER_UNIQUE_ID,
        DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED,
      );
    }
    return embeddedContentRetained(locus);
  }
  // Fail closed: an unrecognized structure or an unclassified PHI-bearing locus is category (R).
  if (locus.category === undefined || locus.kind === "unknown") {
    return blocked(
      locus.path,
      SAFE_HARBOR_CATEGORIES.OTHER_UNIQUE_ID,
      DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED,
    );
  }
  // Retention needs THREE independent keys to line up, and any one of them missing means the policy
  // transform runs instead:
  //   1. the adapter proposed a class for this locus;
  //   2. the CONFIGURED OPTIONS list that class (an adapter cannot retain anything by itself, and an
  //      options bag that never mentions retention keeps nothing);
  //   3. the resolved category is one a limited data set may carry at all: never one of the sixteen
  //      direct identifiers §164.514(e)(2) enumerates. A visit-number field routinely carries a
  //      medical record or account number, typed as such by the standard's own identifier-type code,
  //      and keeping THAT would republish in the clear the very identifier the pass pseudonymized
  //      elsewhere in the same document.
  // It is also reached only AFTER the three fail-closed guards above, so free text and unrecognized
  // structure can never be retained however an adapter marks them; and a kept locus is always recorded.
  //
  // Key 3 has exactly ONE narrower form, for the list's only PARTIAL exclusion. §164.514(e)(2)(ii)
  // removes postal address information "other than town or city, State, and zip code", so a locus an
  // adapter marked as one of those NAMED PARTS is checked against `isRetainablePart` instead: class,
  // category and part name must all line up. `GEOGRAPHIC` stays a category `isRetainableCategory`
  // refuses, so an unmarked geographic locus (a whole address, a county code, a birth place) takes
  // its policy transform exactly as before. Nothing widens by omission: a part name the allow-list
  // does not carry falls through to the transform like any other missing key.
  if (locus.retention !== undefined && retains(retainedLoci, locus.retention)) {
    const keep =
      locus.retainedPart === undefined
        ? isRetainableCategory(locus.category)
        : isRetainablePart(locus.retention, locus.category, locus.retainedPart);
    if (keep) {
      return retainedResidual(locus, locus.category);
    }
  }
  const transform = policy.transforms[locus.category];
  // A referenced identifier is replaced rather than removed, so the links to it still resolve. It is
  // reached only after every fail-closed guard above, so an unclassified or unrecognized locus is
  // blocked however an adapter marked it.
  if (locus.referencedId === true) {
    return referencedIdOutcome(transform, locus, locus.category, context, standIns);
  }
  return applyTransform(transform, locus, locus.category, context, referenceYear);
}

/**
 * Refuse a caller's options that are no object (a `null` above all, which a default parameter does
 * not replace) with this library's own error, before anything reads them: reading a key of one
 * throws a native `TypeError`, which carries no code to branch on. Every entry point calls it first.
 *
 * @param options - The options argument as the caller passed it.
 * @throws {DeidError} A `DeidError` with `DEID_POLICY_INVALID` when `options` is not an object.
 * @internal
 */
export function assertOptionsObject(options: unknown): void {
  if (options === null || typeof options !== "object") {
    throw new DeidError(
      FATAL_CODES.DEID_POLICY_INVALID,
      "de-identify requires its options to be an object: pass one, or leave the argument out for the built-in Safe Harbor policy",
    );
  }
}

/**
 * De-identify a format-agnostic {@link LocusModel} under a policy. Returns the transformed document
 * and a value-free manifest. The input model is never mutated; the result is deeply frozen.
 *
 * The output is **"Safe-Harbor-transformed per the configured policy"**: it is not certified
 * de-identified, and Expert Determination is not rendered.
 *
 * @param model - The located candidate values to de-identify.
 * @param options - The policy and (for keyed transforms) the key context. Omitted, it is `{}`: the
 *   built-in Safe Harbor policy, no retention, no key, and no redactor.
 * @returns The frozen {@link DeidResult}: transformed document + value-free manifest.
 * @throws {@link DeidError} `EMPTY_INPUT` if the model is null or carries no locus list; `DEID_NO_KEY`
 *   if a keyed transform is required but no key context was supplied; `DEID_POLICY_INVALID` if
 *   `options` is given but is not an object (`null`, a string, a number), or if a
 *   `safe-harbor`-labelled policy is asked to retain an identifying locus or to keep display text.
 * @example
 * ```ts
 * import { deidentify, SAFE_HARBOR_CATEGORIES } from "@cosyte/deid";
 *
 * const result = deidentify(
 *   { loci: [{ path: "PID-19", kind: "identifier", category: SAFE_HARBOR_CATEGORIES.SSN, value: "SENTINEL" }] },
 *   {},
 * );
 * result.document.loci[0]?.value;      // => null (removed)
 * result.manifest[0]?.disposition;     // => "removed"
 * ```
 */
export function deidentify(
  model: { readonly loci?: readonly GenericLocus[] },
  options: DeidOptions = {},
): DeidResult {
  const inputLoci: readonly GenericLocus[] | undefined =
    model === null || model === undefined ? undefined : model.loci;
  if (inputLoci === undefined || inputLoci === null) {
    throw new DeidError(FATAL_CODES.EMPTY_INPUT, "de-identify requires a model with a loci array");
  }
  assertOptionsObject(options);
  const policy = resolvePolicy(options.policy);
  // Fail closed on the label: a "safe-harbor"-labelled policy may not retain, however the options bag
  // was built. This is the one route no profile-level check can see.
  assertRetentionContract(policy.name, options.retainedLoci);
  assertDisplayTextContract(policy.name, options.keepDisplayText);
  const builder = new ManifestBuilder();
  const loci: TransformedLocus[] = [];
  // The year an age over 89 is measured at: the year of this call, read once so every locus of one
  // pass is measured alike. The document's own date (a message timestamp, a date of service) is not
  // used: it is earlier than the call in every ordinary case, so it would understate the age the
  // person has when the output is released.
  const referenceYear = new Date().getUTCFullYear();
  // The stand-ins of this call alone: created here and dropped when the call returns, so the mapping
  // from an identifier to its stand-in is never returned, kept or logged.
  const standIns = new ReferencedIdStandIns();

  for (const locus of inputLoci) {
    const outcome = withinDeclaredLength(
      handleLocus(
        locus,
        policy,
        options.context,
        options.redactor,
        options.retainedLoci,
        referenceYear,
        standIns,
        options.keepDisplayText === true,
      ),
      locus,
    );
    loci.push(
      Object.freeze({
        path: locus.path,
        kind: locus.kind,
        value: outcome.value,
        disposition: outcome.disposition,
      }),
    );
    if (outcome.manifest !== undefined) {
      builder.add(outcome.manifest);
    }
  }

  const document: DeidDocument = Object.freeze({ loci: Object.freeze(loci) });
  return Object.freeze({ document, manifest: builder.build() });
}
