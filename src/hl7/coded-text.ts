/**
 * The **display text of HL7 v2 coded elements**: the text components (2, 5, 9 and 11) of every `CE`,
 * `CWE`, `CNE` and `CF` position the pass keeps, at every position {@link HL7_CODED_LOCI} names and at
 * `OBX-5` when `OBX-2` types it as one of the four.
 *
 * The extractor hands each non-empty one to the engine as a display-text locus, which removes it
 * (`DEID_DISPLAY_TEXT_REMOVED`) unless the caller set `keepDisplayText`, and the code beside it is
 * kept. A field the locus map acts on whole, and a repetition another rule rewrites whole, are left to
 * that rule. After the message is written, {@link assertNoCodedText} reads it back by a wider rule of
 * its own and refuses the run if any such text is left.
 *
 * @packageDocumentation
 * @internal
 */

import { type Hl7Message, type Segment } from "@cosyte/hl7";

import { DeidError, FATAL_CODES } from "../codes.js";
import { safeLocusToken } from "../derived-token.js";
import { HL7_CODED_LOCI, HL7_CODED_TEXT_PARTS, type Hl7CodedLocusRule } from "./coded-loci.js";
import { HL7_LOCUS_MAP } from "./locus-map.js";

/**
 * One coded text position that holds a value: the field, the repetition, the 1-based component and,
 * for a coded component of a composite field, the 1-based subcomponent.
 *
 * @internal
 */
export interface Hl7CodedTextPosition {
  readonly field: number;
  readonly rep: number;
  readonly component: number;
  readonly subcomponent?: number;
}

/**
 * The fields of each segment the locus map acts on whole, which this rule leaves to it: the map
 * removes or rebuilds each one, so none keeps a coded component. Built once when the module loads.
 */
const MAPPED_FIELDS: ReadonlyMap<string, ReadonlySet<number>> = new Map(
  Object.entries(HL7_LOCUS_MAP).map(([segment, rules]) => [
    segment,
    new Set(rules.map((rule) => rule.field)),
  ]),
);

/** The rows of each segment the locus map does not decide. Built once when the module loads. */
const CODED_RULES: ReadonlyMap<string, readonly Hl7CodedLocusRule[]> = new Map(
  Object.entries(HL7_CODED_LOCI).map(([segment, entry]) => [
    segment,
    entry.loci.filter((rule) => MAPPED_FIELDS.get(segment)?.has(rule.field) !== true),
  ]),
);

/** A segment the enumeration does not cover has no coded rule. */
const NO_RULES: readonly Hl7CodedLocusRule[] = Object.freeze([]);

/** The value types that make `OBX-5` a coded element, as `OBX-2` declares it. */
const OBX_CODED_VALUE_TYPES: ReadonlySet<string> = new Set(["CE", "CWE", "CNE", "CF"]);

/** `OBX-5` read as a coded element, whichever of the four `OBX-2` names. */
const OBX_VALUE_RULE: Hl7CodedLocusRule = Object.freeze({
  field: 5,
  datatype: "CWE",
  name: "Observation Value",
});

/** `true` when `OBX-2` types this segment's `OBX-5` as a coded element. */
function obxValueIsCoded(seg: Segment, type: string): boolean {
  return type === "OBX" && OBX_CODED_VALUE_TYPES.has(seg.field(2).value.toUpperCase());
}

/**
 * The coded rules of one segment that the locus map does not decide: the enumeration's rows, and
 * `OBX-5` when `OBX-2` types it as a coded element.
 */
function codedRules(seg: Segment, type: string): readonly Hl7CodedLocusRule[] {
  const rows = CODED_RULES.get(type) ?? NO_RULES;
  return obxValueIsCoded(seg, type) ? [...rows, OBX_VALUE_RULE] : rows;
}

/**
 * Every text position of one rule that holds a value, in repetition, component and subcomponent
 * order: the text components of a coded field, or the text subcomponents of a coded component.
 */
function textPositions(seg: Segment, rule: Hl7CodedLocusRule): Hl7CodedTextPosition[] {
  const found: Hl7CodedTextPosition[] = [];
  const { field } = rule;
  seg.field(field).repetitions.forEach((repetition, rep) => {
    if (rule.component === undefined) {
      for (const component of HL7_CODED_TEXT_PARTS) {
        const held = repetition.components[component - 1]?.subcomponents ?? [];
        if (held.some((s) => s.length > 0)) found.push({ field, rep, component });
      }
      return;
    }
    const { component } = rule;
    const held = repetition.components[component - 1]?.subcomponents;
    for (const subcomponent of HL7_CODED_TEXT_PARTS) {
      if ((held?.[subcomponent - 1] ?? "").length > 0) {
        found.push({ field, rep, component, subcomponent });
      }
    }
  });
  return found;
}

/**
 * Every coded text position of one segment that holds a value, for the extractor to remove. The
 * extractor puts them in document order with the segment's other loci, and leaves a repetition
 * another rule rewrites whole to that rule.
 *
 * @param seg - The segment.
 * @param type - Its bounded segment type.
 * @returns The positions, each one non-empty.
 * @internal
 */
export function codedTextPositions(seg: Segment, type: string): Hl7CodedTextPosition[] {
  return codedRules(seg, type).flatMap((rule) => textPositions(seg, rule));
}

/**
 * The field-level coded text components of a segment's rules, which a rule names whole (components
 * 2, 5, 9 and 11 of every repetition), so the enumeration does not count them as unexamined. A coded
 * component of a composite field is named at a subcomponent, finer than the enumeration counts, so
 * its component stays counted for the code it keeps.
 *
 * @internal
 */
export function examinedCodedComponents(
  seg: Segment,
  type: string,
): { readonly field: number; readonly component: number }[] {
  return codedRules(seg, type)
    .filter((rule) => rule.component === undefined)
    .flatMap((rule) => HL7_CODED_TEXT_PARTS.map((component) => ({ field: rule.field, component })));
}

/**
 * The rule the output check reads, wider than the removal's on purpose so that it catches what the
 * removal misses: every row of the enumeration, the fields the locus map acts on included (it removes
 * or rebuilds each, so none may still hold coded text), and `OBX-5` whenever `OBX-2` types it as one
 * of the four coded datatypes.
 */
function checkedRules(seg: Segment, type: string): readonly Hl7CodedLocusRule[] {
  const rows = HL7_CODED_LOCI[type]?.loci ?? NO_RULES;
  return obxValueIsCoded(seg, type) ? [...rows, OBX_VALUE_RULE] : rows;
}

/**
 * Refuse a written message that still holds the text of a coded element the pass keeps.
 *
 * @param msg - The message as read back from the wire the run returns.
 * @throws {@link DeidError} `DEID_OUTPUT_INVALID`, naming no value, when one is found.
 * @internal
 */
export function assertNoCodedText(msg: Hl7Message): void {
  for (const seg of msg.allSegments()) {
    const type = safeLocusToken(seg.type, "hl7SegmentId");
    if (!checkedRules(seg, type).some((rule) => textPositions(seg, rule).length > 0)) continue;
    throw new DeidError(
      FATAL_CODES.DEID_OUTPUT_INVALID,
      "the text of a coded element (CE or CWE) was found in this run's HL7 v2 output after the " +
        "pass removed every one it reached; no de-identified message is returned for output that " +
        "still holds that free text",
    );
  }
}
