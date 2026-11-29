/**
 * The **display text of HL7 v2 coded elements**: the text components of every `CE` and `CWE` position
 * the pass keeps (`CE.2` text and `CE.5` alternate text, and `CWE.9` original text for a `CWE`), at
 * every position {@link HL7_CODED_LOCI} names and at `OBX-5` when `OBX-2` types it `CE` or `CWE`.
 *
 * The extractor hands each non-empty one to the engine as a display-text locus, which removes it
 * (`DEID_DISPLAY_TEXT_REMOVED`) unless the caller set `keepDisplayText`, and the code beside it is
 * kept. After the message is written, {@link assertNoCodedText} reads it back and refuses the run if
 * any such text is left. Both read the same positions ({@link codedTextPositions}), so the check
 * cannot drift from the removal.
 *
 * A field another rule already acts on whole (the locus map, the organisation-party rules, the
 * carve-out table) is left to that rule.
 *
 * @packageDocumentation
 * @internal
 */

import { type Hl7Message, type Segment } from "@cosyte/hl7";

import { DeidError, FATAL_CODES } from "../codes.js";
import { safeLocusToken } from "../derived-token.js";
import { HL7_CODED_LOCI, HL7_CODED_TEXT_PARTS, type Hl7CodedLocusRule } from "./coded-loci.js";
import { HL7_LOCUS_MAP, HL7_ORGANISATION_PARTY_RULES } from "./locus-map.js";
import { RETAINED_LOCUS_RULES } from "./retain.js";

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

/** The fields of a segment another rule acts on whole, which this rule leaves to it. */
function decidedFields(type: string): ReadonlySet<number> {
  return new Set([
    ...(HL7_LOCUS_MAP[type] ?? []).map((rule) => rule.field),
    ...(HL7_ORGANISATION_PARTY_RULES[type] ?? []).map((rule) => rule.field),
    ...(RETAINED_LOCUS_RULES[type] ?? []).map((rule) => rule.field),
  ]);
}

/** The value types that make `OBX-5` a coded element, as `OBX-2` declares it. */
const OBX_CODED_VALUE_TYPES: ReadonlySet<string> = new Set(["CE", "CWE"]);

/**
 * The coded rules of one segment: the enumeration's rows, and `OBX-5` when `OBX-2` types it as a
 * coded element.
 */
function codedRules(seg: Segment, type: string): readonly Hl7CodedLocusRule[] {
  const rows = HL7_CODED_LOCI[type]?.loci ?? [];
  if (type !== "OBX") return rows;
  const valueType = seg.field(2).value.toUpperCase();
  if (!OBX_CODED_VALUE_TYPES.has(valueType)) return rows;
  return [
    ...rows,
    {
      field: 5,
      datatype: valueType === "CE" ? "CE" : "CWE",
      name: "Observation Value",
    },
  ];
}

/**
 * Every coded text position of one segment that holds a value, in field, repetition, component and
 * subcomponent order.
 *
 * @param seg - The segment.
 * @param type - Its bounded segment type.
 * @returns The positions, each one non-empty.
 * @internal
 */
export function codedTextPositions(seg: Segment, type: string): Hl7CodedTextPosition[] {
  const decided = decidedFields(type);
  const rules = codedRules(seg, type).filter((rule) => !decided.has(rule.field));
  // Field by field in ascending order (`OBX-5` is the one rule not in the table's order), then each
  // repetition, then each rule of that field in the table's component order.
  const fields = [...new Set(rules.map((rule) => rule.field))].sort((a, b) => a - b);
  const found: Hl7CodedTextPosition[] = [];
  for (const field of fields) {
    const ofField = rules.filter((rule) => rule.field === field);
    seg.field(field).repetitions.forEach((repetition, rep) => {
      for (const rule of ofField) {
        const parts = HL7_CODED_TEXT_PARTS[rule.datatype];
        if (rule.component === undefined) {
          for (const component of parts) {
            const held = repetition.components[component - 1]?.subcomponents ?? [];
            if (held.some((s) => s.length > 0)) found.push({ field, rep, component });
          }
          continue;
        }
        const held = repetition.components[rule.component - 1]?.subcomponents ?? [];
        for (const subcomponent of parts) {
          if ((held[subcomponent - 1] ?? "").length > 0) {
            found.push({ field, rep, component: rule.component, subcomponent });
          }
        }
      }
    });
  }
  return found;
}

/**
 * The field-level coded text components of a segment's rules, which a rule names whole (component 2,
 * 5 and, for a `CWE`, 9 of every repetition), so the enumeration does not count them as unexamined.
 * A coded component of a composite field is named at a subcomponent, finer than the enumeration
 * counts, so its component stays counted for the code it keeps.
 *
 * @internal
 */
export function examinedCodedComponents(
  seg: Segment,
  type: string,
): { readonly field: number; readonly component: number }[] {
  const decided = decidedFields(type);
  return codedRules(seg, type)
    .filter((rule) => rule.component === undefined && !decided.has(rule.field))
    .flatMap((rule) =>
      HL7_CODED_TEXT_PARTS[rule.datatype].map((component) => ({ field: rule.field, component })),
    );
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
    if (codedTextPositions(seg, type).length === 0) continue;
    throw new DeidError(
      FATAL_CODES.DEID_OUTPUT_INVALID,
      "the text of a coded element (CE or CWE) was found in this run's HL7 v2 output after the " +
        "pass removed every one it reached; no de-identified message is returned for output that " +
        "still holds that free text",
    );
  }
}
