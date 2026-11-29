/**
 * The **coded-element enumeration** for HL7 v2: every position the **HL7 v2.5.1** segment and datatype
 * definitions type as a `CE` (coded element) or a `CWE` (coded with exceptions), in every segment this
 * adapter can hand through: {@link HL7_PASSED_THROUGH_SEGMENTS} and the five segments it maps field by
 * field (`PID`, `NK1`, `GT1`, `IN1`, `IN2`). It carries no value: a segment name, a field number, an
 * optional component number, the datatype, and the name the standard gives the position.
 *
 * **Why.** A coded element carries a code and, beside it, display text: `CE.2` text and `CE.5`
 * alternate text, and for a `CWE` also `CWE.9` original text. That text is typed by a person or
 * copied from a local code list, so it can carry a name, a date or a place, while the code carries
 * the clinical meaning. The extractor removes those text components wherever the pass keeps the code
 * and records each removal (`DEID_DISPLAY_TEXT_REMOVED`), and the adapter checks the written message
 * for any left. An HL7 v2 message does not declare its field datatypes, so, as for the date
 * enumeration, the classification is written down here once rather than guessed from a value.
 *
 * **The unit.** A row with no `component` is a field of type `CE` or `CWE`: its text is at components
 * 2 and 5 (and 9 for a `CWE`) of every repetition. A row with a `component` is a `CE` or `CWE`
 * component of a composite field (`OBR-15.1`, the specimen source name or code of an `SPS`): its text
 * is at subcomponents 2 and 5 (and 9) of that component. `OBX-5` is not here: `OBX-2` types it in the
 * message, and a `CE` or `CWE` value there is read the same way.
 *
 * **Source.** Derived from the HL7 v2.5.1 segment and datatype definitions as published by Caristix
 * at `https://hl7-definition.caristix.com/v2/HL7v2.5.1`, retrieved 2026-11-29: for each segment, every
 * field whose datatype is `CE` or `CWE`, and every component of a field's datatype whose datatype is
 * `CE` or `CWE`. Re-derive a row by opening the segment's page, walking its fields from 1 to
 * `fields`, and opening the datatype page of each composite field. `RXV` is on the retain-list but is
 * not defined in v2.5.1, and that source publishes no definition of `OMC` or `MCP`, so the three carry
 * no row: a coded text in them is handed through and counted as unexamined, a stated limitation.
 *
 * **Not here.** A `CNE` or a `CF` position (coded with no exceptions, coded formatted text), and a
 * coded element nested two composites deep, which the HL7 v2 encoding cannot hold apart from its
 * parent component. A field the locus map, the organisation-party rules or the carve-out table
 * already acts on whole is left to that rule.
 *
 * @packageDocumentation
 * @internal
 */

import { HL7_PASSED_THROUGH_SEGMENTS } from "./date-loci.js";

/** The two coded datatypes whose text this enumeration locates. @internal */
export type Hl7CodedDatatype = "CE" | "CWE";

/**
 * One coded position of one segment. `component` is present exactly when the coded element is a
 * component of a composite field.
 *
 * @internal
 */
export interface Hl7CodedLocusRule {
  /** 1-based HL7 field number. */
  readonly field: number;
  /** 1-based component number, when the coded element is a component of a composite field. */
  readonly component?: number;
  /** The datatype v2.5.1 gives the position. */
  readonly datatype: Hl7CodedDatatype;
  /** The composite field datatype the component sits in, when it is one. */
  readonly composite?: string;
  /** The name the v2.5.1 definition gives the position. Never a value. */
  readonly name: string;
}

/** One segment's coded positions, with the extent of the walk they came from. @internal */
export interface Hl7SegmentCodedLoci {
  /** The chapter of the v2.5.1 standard that defines the segment, when it is defined. */
  readonly chapter?: string;
  /** How many fields the v2.5.1 definition has; 0 when it does not define the segment. */
  readonly fields: number;
  /** Every coded position of the segment, in ascending field then component order. */
  readonly loci: readonly Hl7CodedLocusRule[];
  /** Why the row set is what it is, where that is not plain from the definition. */
  readonly note?: string;
}

/**
 * The text components of a coded element: text and alternate text, and for a `CWE` its original
 * text. The code, the coding system and the version stay.
 *
 * @internal
 */
export const HL7_CODED_TEXT_PARTS: Readonly<Record<Hl7CodedDatatype, readonly number[]>> =
  Object.freeze({ CE: Object.freeze([2, 5]), CWE: Object.freeze([2, 5, 9]) });

/** Shorthand for a field of a coded datatype. */
function f(field: number, datatype: Hl7CodedDatatype, name: string): Hl7CodedLocusRule {
  return { field, datatype, name };
}

/** Shorthand for a coded component of a composite field. */
function c(
  field: number,
  component: number,
  datatype: Hl7CodedDatatype,
  composite: string,
  name: string,
): Hl7CodedLocusRule {
  return { field, component, datatype, composite, name };
}

/** Freeze one segment's entry and its rows. */
function segment(entry: {
  readonly chapter?: string;
  readonly fields: number;
  readonly loci?: readonly Hl7CodedLocusRule[];
  readonly note?: string;
}): Hl7SegmentCodedLoci {
  return Object.freeze({ ...entry, loci: Object.freeze([...(entry.loci ?? [])]) });
}

/**
 * The enumeration: every segment of {@link HL7_PASSED_THROUGH_SEGMENTS} plus the five mapped
 * segments, and every `CE` or `CWE` position v2.5.1 gives each one. A segment with none appears with
 * an empty list, so "walked and carries none" and "never walked" are different facts.
 *
 * @internal
 */
export const HL7_CODED_LOCI: Readonly<Record<string, Hl7SegmentCodedLoci>> = Object.freeze({
  MSH: segment({
    chapter: "2",
    fields: 21,
    loci: [
      c(12, 2, "CE", "VID", "Version ID: Internationalization Code"),
      c(12, 3, "CE", "VID", "Version ID: International Version Id"),
      f(19, "CE", "Principal Language Of Message"),
    ],
  }),
  MSA: segment({
    chapter: "2",
    fields: 6,
    loci: [f(6, "CE", "Error Condition")],
  }),
  EVN: segment({
    chapter: "3",
    fields: 7,
    loci: [
      c(5, 16, "CE", "XCN", "Operator ID: Name Context"),
      c(5, 22, "CWE", "XCN", "Operator ID: Assigning Jurisdiction"),
      c(5, 23, "CWE", "XCN", "Operator ID: Assigning Agency Or Department"),
    ],
  }),
  ERR: segment({
    chapter: "2",
    fields: 12,
    loci: [
      c(1, 4, "CE", "ELD", "Error Code and Location: Code Identifying Error"),
      f(3, "CWE", "HL7 Error Code"),
      f(5, "CWE", "Application Error Code"),
      f(10, "CWE", "Override Type"),
      f(11, "CWE", "Override Reason Code"),
    ],
  }),
  SFT: segment({ chapter: "2", fields: 6, loci: [] }),
  DSC: segment({ chapter: "2", fields: 2, loci: [] }),
  DSP: segment({ chapter: "5", fields: 5, loci: [] }),
  QAK: segment({
    chapter: "5",
    fields: 6,
    loci: [f(3, "CE", "Message Query Name")],
  }),
  QPD: segment({
    chapter: "5",
    fields: 3,
    loci: [f(1, "CE", "Message Query Name")],
  }),
  QRF: segment({
    chapter: "5",
    fields: 10,
    loci: [c(9, 11, "CE", "TQ", "When Quantity/Timing Qualifier: Occurrence Duration")],
  }),
  QRI: segment({
    chapter: "5",
    fields: 3,
    loci: [f(3, "CE", "Algorithm Descriptor")],
  }),
  QID: segment({
    chapter: "5",
    fields: 2,
    loci: [f(2, "CE", "Message Query Name")],
  }),
  RDF: segment({ chapter: "5", fields: 2, loci: [] }),
  RDT: segment({ chapter: "5", fields: 1, loci: [] }),
  EQL: segment({
    chapter: "5",
    fields: 4,
    loci: [f(3, "CE", "EQL Query Name")],
  }),
  OMC: segment({
    fields: 0,
    note: "The v2.5.1 source this table is derived from publishes no definition of this segment, so no coded position of it is located here.",
  }),
  PV1: segment({
    chapter: "3",
    fields: 52,
    loci: [
      c(5, 9, "CWE", "CX", "Preadmit Number: Assigning Jurisdiction"),
      c(5, 10, "CWE", "CX", "Preadmit Number: Assigning Agency Or Department"),
      c(7, 16, "CE", "XCN", "Attending Doctor: Name Context"),
      c(7, 22, "CWE", "XCN", "Attending Doctor: Assigning Jurisdiction"),
      c(7, 23, "CWE", "XCN", "Attending Doctor: Assigning Agency Or Department"),
      c(8, 16, "CE", "XCN", "Referring Doctor: Name Context"),
      c(8, 22, "CWE", "XCN", "Referring Doctor: Assigning Jurisdiction"),
      c(8, 23, "CWE", "XCN", "Referring Doctor: Assigning Agency Or Department"),
      c(9, 16, "CE", "XCN", "Consulting Doctor: Name Context"),
      c(9, 22, "CWE", "XCN", "Consulting Doctor: Assigning Jurisdiction"),
      c(9, 23, "CWE", "XCN", "Consulting Doctor: Assigning Agency Or Department"),
      c(17, 16, "CE", "XCN", "Admitting Doctor: Name Context"),
      c(17, 22, "CWE", "XCN", "Admitting Doctor: Assigning Jurisdiction"),
      c(17, 23, "CWE", "XCN", "Admitting Doctor: Assigning Agency Or Department"),
      c(19, 9, "CWE", "CX", "Visit Number: Assigning Jurisdiction"),
      c(19, 10, "CWE", "CX", "Visit Number: Assigning Agency Or Department"),
      f(38, "CE", "Diet Type"),
      c(50, 9, "CWE", "CX", "Alternate Visit ID: Assigning Jurisdiction"),
      c(50, 10, "CWE", "CX", "Alternate Visit ID: Assigning Agency Or Department"),
      c(52, 16, "CE", "XCN", "Other Healthcare Provider: Name Context"),
      c(52, 22, "CWE", "XCN", "Other Healthcare Provider: Assigning Jurisdiction"),
      c(52, 23, "CWE", "XCN", "Other Healthcare Provider: Assigning Agency Or Department"),
    ],
  }),
  PV2: segment({
    chapter: "3",
    fields: 49,
    loci: [
      f(2, "CE", "Accommodation Code"),
      f(3, "CE", "Admit Reason"),
      f(4, "CE", "Transfer Reason"),
      c(13, 16, "CE", "XCN", "Referral Source Code: Name Context"),
      c(13, 22, "CWE", "XCN", "Referral Source Code: Assigning Jurisdiction"),
      c(13, 23, "CWE", "XCN", "Referral Source Code: Assigning Agency Or Department"),
      f(30, "CE", "Patient Charge Adjustment Code"),
      f(38, "CE", "Mode of Arrival Code"),
      f(39, "CE", "Recreational Drug Use Code"),
      f(40, "CE", "Admission Level of Care Code"),
      f(41, "CE", "Precaution Code"),
      f(42, "CE", "Patient Condition Code"),
      f(45, "CE", "Advance Directive Code"),
    ],
  }),
  PD1: segment({
    chapter: "3",
    fields: 21,
    loci: [
      c(4, 16, "CE", "XCN", "Patient Primary Care Provider Name and ID No.: Name Context"),
      c(
        4,
        22,
        "CWE",
        "XCN",
        "Patient Primary Care Provider Name and ID No.: Assigning Jurisdiction",
      ),
      c(
        4,
        23,
        "CWE",
        "XCN",
        "Patient Primary Care Provider Name and ID No.: Assigning Agency Or Department",
      ),
      c(10, 9, "CWE", "CX", "Duplicate Patient: Assigning Jurisdiction"),
      c(10, 10, "CWE", "CX", "Duplicate Patient: Assigning Agency Or Department"),
      f(11, "CE", "Publicity Code"),
      f(15, "CE", "Advance Directive Code"),
    ],
  }),
  DB1: segment({
    chapter: "3",
    fields: 8,
    loci: [
      c(3, 9, "CWE", "CX", "Disabled Person Identifier: Assigning Jurisdiction"),
      c(3, 10, "CWE", "CX", "Disabled Person Identifier: Assigning Agency Or Department"),
    ],
  }),
  PDC: segment({
    chapter: "7",
    fields: 15,
    loci: [
      f(2, "CE", "Country"),
      f(5, "CE", "Generic Name"),
      f(9, "CE", "Product Code"),
      c(12, 2, "CE", "CQ", "Labeled Shelf Life: Units"),
      c(13, 2, "CE", "CQ", "Expected Shelf Life: Units"),
    ],
  }),
  IN3: segment({
    chapter: "6",
    fields: 25,
    loci: [
      c(2, 9, "CWE", "CX", "Certification Number: Assigning Jurisdiction"),
      c(2, 10, "CWE", "CX", "Certification Number: Assigning Agency Or Department"),
      c(3, 16, "CE", "XCN", "Certified By: Name Context"),
      c(3, 22, "CWE", "XCN", "Certified By: Assigning Jurisdiction"),
      c(3, 23, "CWE", "XCN", "Certified By: Assigning Agency Or Department"),
      c(8, 16, "CE", "XCN", "Operator: Name Context"),
      c(8, 22, "CWE", "XCN", "Operator: Assigning Jurisdiction"),
      c(8, 23, "CWE", "XCN", "Operator: Assigning Agency Or Department"),
      f(12, "CE", "Non-Concur Code/Description"),
      c(14, 16, "CE", "XCN", "Physician Reviewer: Name Context"),
      c(14, 22, "CWE", "XCN", "Physician Reviewer: Assigning Jurisdiction"),
      c(14, 23, "CWE", "XCN", "Physician Reviewer: Assigning Agency Or Department"),
      f(17, "CE", "Appeal Reason"),
      f(18, "CE", "Certification Agency"),
      c(25, 16, "CE", "XCN", "Second Opinion Physician: Name Context"),
      c(25, 22, "CWE", "XCN", "Second Opinion Physician: Assigning Jurisdiction"),
      c(25, 23, "CWE", "XCN", "Second Opinion Physician: Assigning Agency Or Department"),
    ],
  }),
  AL1: segment({
    chapter: "3",
    fields: 6,
    loci: [
      f(2, "CE", "Allergen Type Code"),
      f(3, "CE", "Allergen Code/Mnemonic/Description"),
      f(4, "CE", "Allergy Severity Code"),
    ],
  }),
  DG1: segment({
    chapter: "6",
    fields: 21,
    loci: [
      f(3, "CE", "Diagnosis Code - DG1"),
      f(7, "CE", "Major Diagnostic Category"),
      f(8, "CE", "Diagnostic Related Group"),
      f(11, "CE", "Outlier Type"),
      c(13, 5, "CE", "CP", "Outlier Cost: Range Units"),
      c(16, 16, "CE", "XCN", "Diagnosing Clinician: Name Context"),
      c(16, 22, "CWE", "XCN", "Diagnosing Clinician: Assigning Jurisdiction"),
      c(16, 23, "CWE", "XCN", "Diagnosing Clinician: Assigning Agency Or Department"),
    ],
  }),
  PRB: segment({
    chapter: "12",
    fields: 25,
    loci: [
      f(3, "CE", "Problem ID"),
      f(10, "CE", "Problem Classification"),
      f(11, "CE", "Problem Management Discipline"),
      f(12, "CE", "Problem Persistence"),
      f(13, "CE", "Problem Confirmation Status"),
      f(14, "CE", "Problem Life Cycle Status"),
      f(18, "CE", "Problem Ranking"),
      f(19, "CE", "Certainty of Problem (0-1)"),
      f(21, "CE", "Individual Awareness of Problem"),
      f(22, "CE", "Problem Prognosis"),
      f(23, "CE", "Individual Awareness of Prognosis"),
      f(25, "CE", "Security/Sensitivity"),
    ],
  }),
  IAM: segment({
    chapter: "3",
    fields: 20,
    loci: [
      f(2, "CE", "Allergen Type Code"),
      f(3, "CE", "Allergen Code/Mnemonic/Description"),
      f(4, "CE", "Allergy Severity Code"),
      f(9, "CE", "Sensitivity to Causative Agent Code"),
      f(10, "CE", "Allergen Group Code/Mnemonic/Description"),
      c(14, 9, "CE", "XPN", "Reported By: Name Context"),
      f(15, "CE", "Relationship to Patient Code"),
      f(16, "CE", "Alert Device Code"),
      f(17, "CE", "Allergy Clinical Status Code"),
      c(18, 16, "CE", "XCN", "Statused by Person: Name Context"),
      c(18, 22, "CWE", "XCN", "Statused by Person: Assigning Jurisdiction"),
      c(18, 23, "CWE", "XCN", "Statused by Person: Assigning Agency Or Department"),
    ],
  }),
  GOL: segment({
    chapter: "12",
    fields: 21,
    loci: [
      f(3, "CE", "Goal ID"),
      f(9, "CE", "Goal Classification"),
      f(10, "CE", "Goal Management Discipline"),
      f(11, "CE", "Current Goal Review Status"),
      c(15, 11, "CE", "TQ", "Goal Review Interval: Occurrence Duration"),
      f(16, "CE", "Goal Evaluation"),
      f(18, "CE", "Goal Life Cycle Status"),
      f(20, "CE", "Goal Target Type"),
      c(21, 9, "CE", "XPN", "Goal Target Name: Name Context"),
    ],
  }),
  PR1: segment({
    chapter: "6",
    fields: 20,
    loci: [
      f(3, "CE", "Procedure Code"),
      c(8, 16, "CE", "XCN", "Anesthesiologist: Name Context"),
      c(8, 22, "CWE", "XCN", "Anesthesiologist: Assigning Jurisdiction"),
      c(8, 23, "CWE", "XCN", "Anesthesiologist: Assigning Agency Or Department"),
      c(11, 16, "CE", "XCN", "Surgeon: Name Context"),
      c(11, 22, "CWE", "XCN", "Surgeon: Assigning Jurisdiction"),
      c(11, 23, "CWE", "XCN", "Surgeon: Assigning Agency Or Department"),
      c(12, 16, "CE", "XCN", "Procedure Practitioner: Name Context"),
      c(12, 22, "CWE", "XCN", "Procedure Practitioner: Assigning Jurisdiction"),
      c(12, 23, "CWE", "XCN", "Procedure Practitioner: Assigning Agency Or Department"),
      f(13, "CE", "Consent Code"),
      f(15, "CE", "Associated Diagnosis Code"),
      f(16, "CE", "Procedure Code Modifier"),
      f(18, "CE", "Tissue Type Code"),
    ],
  }),
  OBR: segment({
    chapter: "4",
    fields: 50,
    loci: [
      f(4, "CE", "Universal Service Identifier"),
      c(9, 2, "CE", "CQ", "Collection Volume: Units"),
      c(10, 16, "CE", "XCN", "Collector Identifier: Name Context"),
      c(10, 22, "CWE", "XCN", "Collector Identifier: Assigning Jurisdiction"),
      c(10, 23, "CWE", "XCN", "Collector Identifier: Assigning Agency Or Department"),
      f(12, "CE", "Danger Code"),
      c(15, 1, "CWE", "SPS", "Specimen Source: Specimen Source Name Or Code"),
      c(15, 2, "CWE", "SPS", "Specimen Source: Additives"),
      c(15, 4, "CWE", "SPS", "Specimen Source: Body Site"),
      c(15, 5, "CWE", "SPS", "Specimen Source: Site Modifier"),
      c(15, 6, "CWE", "SPS", "Specimen Source: Collection Method Modifier Code"),
      c(15, 7, "CWE", "SPS", "Specimen Source: Specimen Role"),
      c(16, 16, "CE", "XCN", "Ordering Provider: Name Context"),
      c(16, 22, "CWE", "XCN", "Ordering Provider: Assigning Jurisdiction"),
      c(16, 23, "CWE", "XCN", "Ordering Provider: Assigning Agency Or Department"),
      c(23, 2, "CE", "MOC", "Charge to Practice: Charge Code"),
      c(26, 1, "CE", "PRL", "Parent Result: Parent Observation Identifier"),
      c(27, 11, "CE", "TQ", "Quantity/Timing: Occurrence Duration"),
      c(28, 16, "CE", "XCN", "Result Copies To: Name Context"),
      c(28, 22, "CWE", "XCN", "Result Copies To: Assigning Jurisdiction"),
      c(28, 23, "CWE", "XCN", "Result Copies To: Assigning Agency Or Department"),
      f(31, "CE", "Reason for Study"),
      f(38, "CE", "Transport Logistics of Collected Sample"),
      f(39, "CE", "Collector's Comment"),
      f(40, "CE", "Transport Arrangement Responsibility"),
      f(43, "CE", "Planned Patient Transport Comment"),
      f(44, "CE", "Procedure Code"),
      f(45, "CE", "Procedure Code Modifier"),
      f(46, "CE", "Placer Supplemental Service Information"),
      f(47, "CE", "Filler Supplemental Service Information"),
      f(48, "CWE", "Medically Necessary Duplicate Procedure Reason."),
      f(50, "CWE", "Parent Universal Service Identifier"),
    ],
  }),
  ORC: segment({
    chapter: "4",
    fields: 31,
    loci: [
      c(7, 11, "CE", "TQ", "Quantity/Timing: Occurrence Duration"),
      c(10, 16, "CE", "XCN", "Entered By: Name Context"),
      c(10, 22, "CWE", "XCN", "Entered By: Assigning Jurisdiction"),
      c(10, 23, "CWE", "XCN", "Entered By: Assigning Agency Or Department"),
      c(11, 16, "CE", "XCN", "Verified By: Name Context"),
      c(11, 22, "CWE", "XCN", "Verified By: Assigning Jurisdiction"),
      c(11, 23, "CWE", "XCN", "Verified By: Assigning Agency Or Department"),
      c(12, 16, "CE", "XCN", "Ordering Provider: Name Context"),
      c(12, 22, "CWE", "XCN", "Ordering Provider: Assigning Jurisdiction"),
      c(12, 23, "CWE", "XCN", "Ordering Provider: Assigning Agency Or Department"),
      f(16, "CE", "Order Control Code Reason"),
      f(17, "CE", "Entering Organization"),
      f(18, "CE", "Entering Device"),
      c(19, 16, "CE", "XCN", "Action By: Name Context"),
      c(19, 22, "CWE", "XCN", "Action By: Assigning Jurisdiction"),
      c(19, 23, "CWE", "XCN", "Action By: Assigning Agency Or Department"),
      f(20, "CE", "Advanced Beneficiary Notice Code"),
      f(25, "CWE", "Order Status Modifier"),
      f(26, "CWE", "Advanced Beneficiary Notice Override Reason"),
      f(28, "CWE", "Confidentiality Code"),
      f(29, "CWE", "Order Type"),
      f(31, "CWE", "Parent Universal Service Identifier"),
    ],
  }),
  SPM: segment({
    chapter: "7",
    fields: 29,
    loci: [
      f(4, "CWE", "Specimen Type"),
      f(5, "CWE", "Specimen Type Modifier"),
      f(6, "CWE", "Specimen Additives"),
      f(7, "CWE", "Specimen Collection Method"),
      f(8, "CWE", "Specimen Source Site"),
      f(9, "CWE", "Specimen Source Site Modifier"),
      f(10, "CWE", "Specimen Collection Site"),
      f(11, "CWE", "Specimen Role"),
      c(12, 2, "CE", "CQ", "Specimen Collection Amount: Units"),
      f(15, "CWE", "Specimen Handling Code"),
      f(16, "CWE", "Specimen Risk Code"),
      f(21, "CWE", "Specimen Reject Reason"),
      f(22, "CWE", "Specimen Quality"),
      f(23, "CWE", "Specimen Appropriateness"),
      f(24, "CWE", "Specimen Condition"),
      c(25, 2, "CE", "CQ", "Specimen Current Quantity: Units"),
      f(27, "CWE", "Container Type"),
      f(28, "CWE", "Container Condition"),
      f(29, "CWE", "Specimen Child Role"),
    ],
  }),
  TQ1: segment({
    chapter: "4",
    fields: 14,
    loci: [
      c(2, 2, "CE", "CQ", "Quantity: Units"),
      c(3, 1, "CWE", "RPT", "Repeat Pattern: Repeat Pattern Code"),
      c(5, 2, "CE", "CQ", "Relative Time and Units: Units"),
      c(6, 2, "CE", "CQ", "Service Duration: Units"),
      f(9, "CWE", "Priority"),
      c(13, 2, "CE", "CQ", "Occurrence duration: Units"),
    ],
  }),
  TQ2: segment({
    chapter: "4",
    fields: 10,
    loci: [c(8, 2, "CE", "CQ", "Sequence Condition Time Interval: Units")],
  }),
  UB1: segment({
    chapter: "6",
    fields: 23,
    loci: [
      f(12, "CE", "Special Program Indicator (44)"),
      f(13, "CE", "PSRO/UR Approval Indicator (87)"),
      f(17, "CE", "Occurrence Span (33)"),
    ],
  }),
  UB2: segment({ chapter: "6", fields: 17, loci: [] }),
  FT1: segment({
    chapter: "6",
    fields: 31,
    loci: [
      f(7, "CE", "Transaction Code"),
      c(11, 5, "CE", "CP", "Transaction Amount - Extended: Range Units"),
      c(12, 5, "CE", "CP", "Transaction Amount - Unit: Range Units"),
      f(13, "CE", "Department Code"),
      f(14, "CE", "Insurance Plan ID"),
      c(15, 5, "CE", "CP", "Insurance Amount: Range Units"),
      f(19, "CE", "Diagnosis Code - FT1"),
      c(20, 16, "CE", "XCN", "Performed By Code: Name Context"),
      c(20, 22, "CWE", "XCN", "Performed By Code: Assigning Jurisdiction"),
      c(20, 23, "CWE", "XCN", "Performed By Code: Assigning Agency Or Department"),
      c(21, 16, "CE", "XCN", "Ordered By Code: Name Context"),
      c(21, 22, "CWE", "XCN", "Ordered By Code: Assigning Jurisdiction"),
      c(21, 23, "CWE", "XCN", "Ordered By Code: Assigning Agency Or Department"),
      c(22, 5, "CE", "CP", "Unit Cost: Range Units"),
      c(24, 16, "CE", "XCN", "Entered By Code: Name Context"),
      c(24, 22, "CWE", "XCN", "Entered By Code: Assigning Jurisdiction"),
      c(24, 23, "CWE", "XCN", "Entered By Code: Assigning Agency Or Department"),
      f(25, "CE", "Procedure Code"),
      f(26, "CE", "Procedure Code Modifier"),
      f(27, "CE", "Advanced Beneficiary Notice Code"),
      f(28, "CWE", "Medically Necessary Duplicate Procedure Reason."),
      c(30, 9, "CWE", "CX", "Payment Reference ID: Assigning Jurisdiction"),
      c(30, 10, "CWE", "CX", "Payment Reference ID: Assigning Agency Or Department"),
    ],
  }),
  RXA: segment({
    chapter: "4",
    fields: 26,
    loci: [
      f(5, "CE", "Administered Code"),
      f(7, "CE", "Administered Units"),
      f(8, "CE", "Administered Dosage Form"),
      f(9, "CE", "Administration Notes"),
      c(10, 16, "CE", "XCN", "Administering Provider: Name Context"),
      c(10, 22, "CWE", "XCN", "Administering Provider: Assigning Jurisdiction"),
      c(10, 23, "CWE", "XCN", "Administering Provider: Assigning Agency Or Department"),
      f(14, "CE", "Administered Strength Units"),
      f(17, "CE", "Substance Manufacturer Name"),
      f(18, "CE", "Substance/Treatment Refusal Reason"),
      f(19, "CE", "Indication"),
      f(24, "CWE", "Administered Drug Strength Volume Units"),
      f(25, "CWE", "Administered Barcode Identifier"),
    ],
  }),
  RXC: segment({
    chapter: "4",
    fields: 9,
    loci: [
      f(2, "CE", "Component Code"),
      f(4, "CE", "Component Units"),
      f(6, "CE", "Component Strength Units"),
      f(7, "CE", "Supplementary Code"),
      f(9, "CWE", "Component Drug Strength Volume Units"),
    ],
  }),
  RXD: segment({
    chapter: "4",
    fields: 33,
    loci: [
      f(2, "CE", "Dispense/Give Code"),
      f(5, "CE", "Actual Dispense Units"),
      f(6, "CE", "Actual Dosage Form"),
      c(10, 16, "CE", "XCN", "Dispensing Provider: Name Context"),
      c(10, 22, "CWE", "XCN", "Dispensing Provider: Assigning Jurisdiction"),
      c(10, 23, "CWE", "XCN", "Dispensing Provider: Assigning Agency Or Department"),
      c(12, 2, "CE", "CQ", "Total Daily Dose: Units"),
      f(15, "CE", "Pharmacy/Treatment Supplier's Special Dispensing Instructions"),
      f(17, "CE", "Actual Strength Unit"),
      f(20, "CE", "Substance Manufacturer Name"),
      f(21, "CE", "Indication"),
      f(23, "CE", "Dispense Package Size Unit"),
      f(25, "CE", "Supplementary Code"),
      f(26, "CE", "Initiating Location"),
      f(27, "CE", "Packaging/Assembly Location"),
      f(29, "CWE", "Actual Drug Strength Volume Units"),
      f(30, "CWE", "Dispense to Pharmacy"),
      f(33, "CWE", "Dispense Type"),
    ],
  }),
  RXE: segment({
    chapter: "4",
    fields: 44,
    loci: [
      c(1, 11, "CE", "TQ", "Quantity/Timing: Occurrence Duration"),
      f(2, "CE", "Give Code"),
      f(5, "CE", "Give Units"),
      f(6, "CE", "Give Dosage Form"),
      f(7, "CE", "Provider's Administration Instructions"),
      f(11, "CE", "Dispense Units"),
      c(13, 16, "CE", "XCN", "Ordering Provider's DEA Number: Name Context"),
      c(13, 22, "CWE", "XCN", "Ordering Provider's DEA Number: Assigning Jurisdiction"),
      c(13, 23, "CWE", "XCN", "Ordering Provider's DEA Number: Assigning Agency Or Department"),
      c(14, 16, "CE", "XCN", "Pharmacist/Treatment Supplier's Verifier ID: Name Context"),
      c(
        14,
        22,
        "CWE",
        "XCN",
        "Pharmacist/Treatment Supplier's Verifier ID: Assigning Jurisdiction",
      ),
      c(
        14,
        23,
        "CWE",
        "XCN",
        "Pharmacist/Treatment Supplier's Verifier ID: Assigning Agency Or Department",
      ),
      c(19, 2, "CE", "CQ", "Total Daily Dose: Units"),
      f(21, "CE", "Pharmacy/Treatment Supplier's Special Dispensing Instructions"),
      f(24, "CE", "Give Rate Units"),
      f(26, "CE", "Give Strength Units"),
      f(27, "CE", "Give Indication"),
      f(29, "CE", "Dispense Package Size Unit"),
      f(31, "CE", "Supplementary Code"),
      f(34, "CWE", "Give Drug Strength Volume Units"),
      f(35, "CWE", "Controlled Substance Schedule"),
      f(37, "CWE", "Pharmaceutical Substance Alternative"),
      f(38, "CWE", "Pharmacy of Most Recent Fill"),
      f(40, "CWE", "Dispensing Pharmacy"),
    ],
  }),
  RXG: segment({
    chapter: "4",
    fields: 26,
    loci: [
      c(3, 11, "CE", "TQ", "Quantity/Timing: Occurrence Duration"),
      f(4, "CE", "Give Code"),
      f(7, "CE", "Give Units"),
      f(8, "CE", "Give Dosage Form"),
      f(9, "CE", "Administration Notes"),
      f(13, "CE", "Pharmacy/Treatment Supplier's Special Administration Instructions"),
      f(16, "CE", "Give Rate Units"),
      f(18, "CE", "Give Strength Units"),
      f(21, "CE", "Substance Manufacturer Name"),
      f(22, "CE", "Indication"),
      f(24, "CWE", "Give Drug Strength Volume Units"),
      f(25, "CWE", "Give Barcode Identifier"),
    ],
  }),
  RXO: segment({
    chapter: "4",
    fields: 28,
    loci: [
      f(1, "CE", "Requested Give Code"),
      f(4, "CE", "Requested Give Units"),
      f(5, "CE", "Requested Dosage Form"),
      f(6, "CE", "Provider's Pharmacy/Treatment Instructions"),
      f(7, "CE", "Provider's Administration Instructions"),
      f(10, "CE", "Requested Dispense Code"),
      f(12, "CE", "Requested Dispense Units"),
      c(14, 16, "CE", "XCN", "Ordering Provider's DEA Number: Name Context"),
      c(14, 22, "CWE", "XCN", "Ordering Provider's DEA Number: Assigning Jurisdiction"),
      c(14, 23, "CWE", "XCN", "Ordering Provider's DEA Number: Assigning Agency Or Department"),
      c(15, 16, "CE", "XCN", "Pharmacist/Treatment Supplier's Verifier ID: Name Context"),
      c(
        15,
        22,
        "CWE",
        "XCN",
        "Pharmacist/Treatment Supplier's Verifier ID: Assigning Jurisdiction",
      ),
      c(
        15,
        23,
        "CWE",
        "XCN",
        "Pharmacist/Treatment Supplier's Verifier ID: Assigning Agency Or Department",
      ),
      f(19, "CE", "Requested Give Strength Units"),
      f(20, "CE", "Indication"),
      f(22, "CE", "Requested Give Rate Units"),
      c(23, 2, "CE", "CQ", "Total Daily Dose: Units"),
      f(24, "CE", "Supplementary Code"),
      f(26, "CWE", "Requested Drug Strength Volume Units"),
    ],
  }),
  RXR: segment({
    chapter: "4",
    fields: 6,
    loci: [
      f(1, "CE", "Route"),
      f(2, "CWE", "Administration Site"),
      f(3, "CE", "Administration Device"),
      f(4, "CWE", "Administration Method"),
      f(5, "CE", "Routing Instruction"),
      f(6, "CWE", "Administration Site Modifier"),
    ],
  }),
  RXV: segment({ fields: 0, note: "Not defined in v2.5.1." }),
  SCH: segment({
    chapter: "10",
    fields: 27,
    loci: [
      f(5, "CE", "Schedule ID"),
      f(6, "CE", "Event Reason"),
      f(7, "CE", "Appointment Reason"),
      f(8, "CE", "Appointment Type"),
      f(10, "CE", "Appointment Duration Units"),
      c(11, 11, "CE", "TQ", "Appointment Timing Quantity: Occurrence Duration"),
      c(12, 16, "CE", "XCN", "Placer Contact Person: Name Context"),
      c(12, 22, "CWE", "XCN", "Placer Contact Person: Assigning Jurisdiction"),
      c(12, 23, "CWE", "XCN", "Placer Contact Person: Assigning Agency Or Department"),
      c(16, 16, "CE", "XCN", "Filler Contact Person: Name Context"),
      c(16, 22, "CWE", "XCN", "Filler Contact Person: Assigning Jurisdiction"),
      c(16, 23, "CWE", "XCN", "Filler Contact Person: Assigning Agency Or Department"),
      c(20, 16, "CE", "XCN", "Entered By Person: Name Context"),
      c(20, 22, "CWE", "XCN", "Entered By Person: Assigning Jurisdiction"),
      c(20, 23, "CWE", "XCN", "Entered By Person: Assigning Agency Or Department"),
      f(25, "CE", "Filler Status Code"),
    ],
  }),
  AIG: segment({
    chapter: "10",
    fields: 14,
    loci: [
      f(3, "CE", "Resource ID"),
      f(4, "CE", "Resource Type"),
      f(5, "CE", "Resource Group"),
      f(7, "CE", "Resource Quantity Units"),
      f(10, "CE", "Start Date/Time Offset Units"),
      f(12, "CE", "Duration Units"),
      f(14, "CE", "Filler Status Code"),
    ],
  }),
  AIL: segment({
    chapter: "10",
    fields: 12,
    loci: [
      f(4, "CE", "Location Type-AIL"),
      f(5, "CE", "Location Group"),
      f(8, "CE", "Start Date/Time Offset Units"),
      f(10, "CE", "Duration Units"),
      f(12, "CE", "Filler Status Code"),
    ],
  }),
  AIP: segment({
    chapter: "10",
    fields: 12,
    loci: [
      c(3, 16, "CE", "XCN", "Personnel Resource ID: Name Context"),
      c(3, 22, "CWE", "XCN", "Personnel Resource ID: Assigning Jurisdiction"),
      c(3, 23, "CWE", "XCN", "Personnel Resource ID: Assigning Agency Or Department"),
      f(4, "CE", "Resource Type"),
      f(5, "CE", "Resource Group"),
      f(8, "CE", "Start Date/Time Offset Units"),
      f(10, "CE", "Duration Units"),
      f(12, "CE", "Filler Status Code"),
    ],
  }),
  AIS: segment({
    chapter: "10",
    fields: 12,
    loci: [
      f(3, "CE", "Universal Service Identifier"),
      f(6, "CE", "Start Date/Time Offset Units"),
      f(8, "CE", "Duration Units"),
      f(10, "CE", "Filler Status Code"),
      f(11, "CE", "Placer Supplemental Service Information"),
      f(12, "CE", "Filler Supplemental Service Information"),
    ],
  }),
  ARQ: segment({
    chapter: "10",
    fields: 25,
    loci: [
      f(5, "CE", "Schedule ID"),
      f(6, "CE", "Request Event Reason"),
      f(7, "CE", "Appointment Reason"),
      f(8, "CE", "Appointment Type"),
      f(10, "CE", "Appointment Duration Units"),
      c(15, 16, "CE", "XCN", "Placer Contact Person: Name Context"),
      c(15, 22, "CWE", "XCN", "Placer Contact Person: Assigning Jurisdiction"),
      c(15, 23, "CWE", "XCN", "Placer Contact Person: Assigning Agency Or Department"),
      c(19, 16, "CE", "XCN", "Entered By Person: Name Context"),
      c(19, 22, "CWE", "XCN", "Entered By Person: Assigning Jurisdiction"),
      c(19, 23, "CWE", "XCN", "Entered By Person: Assigning Agency Or Department"),
    ],
  }),
  APR: segment({
    chapter: "10",
    fields: 5,
    loci: [
      c(1, 1, "CWE", "SCV", "Time Selection Criteria: Parameter Class"),
      c(2, 1, "CWE", "SCV", "Resource Selection Criteria: Parameter Class"),
      c(3, 1, "CWE", "SCV", "Location Selection Criteria: Parameter Class"),
      c(5, 1, "CWE", "SCV", "Filler Override Criteria: Parameter Class"),
    ],
  }),
  RGS: segment({
    chapter: "10",
    fields: 3,
    loci: [f(3, "CE", "Resource Group ID")],
  }),
  TXA: segment({
    chapter: "9",
    fields: 23,
    loci: [
      c(5, 16, "CE", "XCN", "Primary Activity Provider Code/Name: Name Context"),
      c(5, 22, "CWE", "XCN", "Primary Activity Provider Code/Name: Assigning Jurisdiction"),
      c(5, 23, "CWE", "XCN", "Primary Activity Provider Code/Name: Assigning Agency Or Department"),
      c(9, 16, "CE", "XCN", "Originator Code/Name: Name Context"),
      c(9, 22, "CWE", "XCN", "Originator Code/Name: Assigning Jurisdiction"),
      c(9, 23, "CWE", "XCN", "Originator Code/Name: Assigning Agency Or Department"),
      c(10, 16, "CE", "XCN", "Assigned Document Authenticator: Name Context"),
      c(10, 22, "CWE", "XCN", "Assigned Document Authenticator: Assigning Jurisdiction"),
      c(10, 23, "CWE", "XCN", "Assigned Document Authenticator: Assigning Agency Or Department"),
      c(11, 16, "CE", "XCN", "Transcriptionist Code/Name: Name Context"),
      c(11, 22, "CWE", "XCN", "Transcriptionist Code/Name: Assigning Jurisdiction"),
      c(11, 23, "CWE", "XCN", "Transcriptionist Code/Name: Assigning Agency Or Department"),
      c(22, 17, "CE", "PPN", "Authentication Person, Time Stamp: Name Context"),
      c(22, 23, "CWE", "PPN", "Authentication Person, Time Stamp: Assigning Jurisdiction"),
      c(22, 24, "CWE", "PPN", "Authentication Person, Time Stamp: Assigning Agency Or Department"),
      c(23, 16, "CE", "XCN", "Distributed Copies (Code and Name of Recipients) : Name Context"),
      c(
        23,
        22,
        "CWE",
        "XCN",
        "Distributed Copies (Code and Name of Recipients) : Assigning Jurisdiction",
      ),
      c(
        23,
        23,
        "CWE",
        "XCN",
        "Distributed Copies (Code and Name of Recipients) : Assigning Agency Or Department",
      ),
    ],
  }),
  MFE: segment({ chapter: "8", fields: 5, loci: [] }),
  MFI: segment({
    chapter: "8",
    fields: 6,
    loci: [f(1, "CE", "Master File Identifier")],
  }),
  MFA: segment({
    chapter: "8",
    fields: 6,
    loci: [f(4, "CE", "MFN Record Level Error Return")],
  }),
  MCP: segment({
    fields: 0,
    note: "The v2.5.1 source this table is derived from publishes no definition of this segment, so no coded position of it is located here.",
  }),
  LDP: segment({
    chapter: "8",
    fields: 12,
    loci: [
      f(2, "CE", "Location Department"),
      f(4, "CE", "Specialty Type"),
      f(12, "CE", "Location Cost Center"),
    ],
  }),
  LCH: segment({
    chapter: "8",
    fields: 5,
    loci: [
      f(4, "CE", "Location Characteristic ID"),
      f(5, "CE", "Location Characteristic Value-LCH"),
    ],
  }),
  LOC: segment({
    chapter: "8",
    fields: 9,
    loci: [f(7, "CE", "License Number")],
  }),
  LRL: segment({
    chapter: "8",
    fields: 6,
    loci: [f(4, "CE", "Location Relationship ID")],
  }),
  LCC: segment({
    chapter: "8",
    fields: 4,
    loci: [
      f(2, "CE", "Location Department"),
      f(3, "CE", "Accommodation Type"),
      f(4, "CE", "Charge Code"),
    ],
  }),
  ROL: segment({
    chapter: "15",
    fields: 12,
    loci: [
      f(3, "CE", "Role-ROL"),
      c(4, 16, "CE", "XCN", "Role Person: Name Context"),
      c(4, 22, "CWE", "XCN", "Role Person: Assigning Jurisdiction"),
      c(4, 23, "CWE", "XCN", "Role Person: Assigning Agency Or Department"),
      f(7, "CE", "Role Duration"),
      f(8, "CE", "Role Action Reason"),
      f(9, "CE", "Provider Type"),
      f(10, "CE", "Organization Unit Type"),
    ],
  }),
  STF: segment({
    chapter: "15",
    fields: 38,
    loci: [
      f(1, "CE", "Primary Key Value - STF"),
      c(2, 9, "CWE", "CX", "Staff Identifier List: Assigning Jurisdiction"),
      c(2, 10, "CWE", "CX", "Staff Identifier List: Assigning Agency Or Department"),
      c(3, 9, "CE", "XPN", "Staff Name: Name Context"),
      f(8, "CE", "Department"),
      f(9, "CE", "Hospital Service - STF"),
      c(12, 2, "CE", "DIN", "Institution Activation Date: Institution Name"),
      c(13, 2, "CE", "DIN", "Institution Inactivation Date: Institution Name"),
      f(14, "CE", "Backup Person ID"),
      f(16, "CE", "Preferred Method of Contact"),
      f(17, "CE", "Marital Status"),
      f(20, "CE", "Employment Status Code"),
      f(27, "CE", "Race"),
      f(28, "CE", "Ethnic Group"),
      f(30, "CWE", "Citizenship"),
      f(33, "CWE", "Institution Relationship Type Code"),
      f(36, "CWE", "Cost Center Code"),
      f(38, "CWE", "Inactive Reason Code"),
    ],
  }),
  PRA: segment({
    chapter: "15",
    fields: 12,
    loci: [
      f(1, "CE", "Primary Key Value - PRA"),
      f(2, "CE", "Practitioner Group"),
      c(7, 1, "CE", "PIP", "Privileges: Privilege"),
      c(7, 2, "CE", "PIP", "Privileges: Privilege Class"),
      f(9, "CE", "Institution"),
      f(11, "CE", "Government Reimbursement Billing Eligibility"),
    ],
  }),
  EDU: segment({
    chapter: "15",
    fields: 9,
    loci: [f(7, "CE", "School Type Code"), f(9, "CWE", "Major Field of Study")],
  }),
  CER: segment({
    chapter: "15",
    fields: 31,
    loci: [
      c(5, 16, "CE", "XCN", "Issuing Authority: Name Context"),
      c(5, 22, "CWE", "XCN", "Issuing Authority: Assigning Jurisdiction"),
      c(5, 23, "CWE", "XCN", "Issuing Authority: Assigning Agency Or Department"),
      f(8, "CWE", "Granting State/Province"),
      f(9, "CWE", "Granting County/Parish"),
      f(10, "CWE", "Certificate Type"),
      f(11, "CWE", "Certificate Domain"),
      f(14, "CWE", "Subject Directory Attribute Extension (Health Professional Data)"),
      f(15, "CWE", "Subject Public Key Info"),
      f(16, "CWE", "Authority Key Identifier"),
      f(18, "CWE", "CRL Distribution Point"),
      f(20, "CWE", "Jurisdiction State/Province"),
      f(21, "CWE", "Jurisdiction County/Parish"),
      f(22, "CWE", "Jurisdiction Breadth"),
      f(30, "CE", "Revocation Reason Code"),
      f(31, "CWE", "Certificate Status"),
    ],
  }),
  CTD: segment({
    chapter: "11",
    fields: 7,
    loci: [
      f(1, "CE", "Contact Role"),
      c(2, 9, "CE", "XPN", "Contact Name: Name Context"),
      f(6, "CE", "Preferred Method of Contact"),
    ],
  }),
  CTI: segment({
    chapter: "7",
    fields: 3,
    loci: [f(2, "CE", "Study Phase Identifier"), f(3, "CE", "Study Scheduled Time Point")],
  }),
  ORG: segment({
    chapter: "15",
    fields: 12,
    loci: [
      f(2, "CE", "Organization Unit Code"),
      f(3, "CE", "Organization Unit Type Code"),
      c(5, 9, "CWE", "CX", "Practitioner Org Unit Identifier: Assigning Jurisdiction"),
      c(5, 10, "CWE", "CX", "Practitioner Org Unit Identifier: Assigning Agency Or Department"),
      f(6, "CE", "Health Care Provider Type Code"),
      f(7, "CE", "Health Care Provider Classification Code"),
      f(8, "CE", "Health Care Provider Area of Specialization Code"),
      f(10, "CE", "Employment Status Code"),
    ],
  }),
  PRC: segment({
    chapter: "8",
    fields: 18,
    loci: [
      f(1, "CE", "Primary Key Value - PRC"),
      f(2, "CE", "Facility ID - PRC"),
      f(3, "CE", "Department"),
      c(5, 5, "CE", "CP", "Price: Range Units"),
      f(14, "CE", "Billing Category"),
    ],
  }),
  PRD: segment({
    chapter: "11",
    fields: 9,
    loci: [
      f(1, "CE", "Provider Role"),
      c(2, 9, "CE", "XPN", "Provider Name: Name Context"),
      f(6, "CE", "Preferred Method of Contact"),
    ],
  }),
  FHS: segment({ chapter: "2", fields: 12, loci: [] }),
  BHS: segment({ chapter: "2", fields: 12, loci: [] }),
  BTS: segment({ chapter: "2", fields: 3, loci: [] }),
  FTS: segment({ chapter: "2", fields: 2, loci: [] }),
  CSR: segment({
    chapter: "7",
    fields: 16,
    loci: [
      f(3, "CE", "Institution Registering the Patient"),
      c(4, 9, "CWE", "CX", "Sponsor Patient ID: Assigning Jurisdiction"),
      c(4, 10, "CWE", "CX", "Sponsor Patient ID: Assigning Agency Or Department"),
      c(5, 9, "CWE", "CX", "Alternate Patient ID - CSR: Assigning Jurisdiction"),
      c(5, 10, "CWE", "CX", "Alternate Patient ID - CSR: Assigning Agency Or Department"),
      c(7, 16, "CE", "XCN", "Person Performing Study Registration: Name Context"),
      c(7, 22, "CWE", "XCN", "Person Performing Study Registration: Assigning Jurisdiction"),
      c(
        7,
        23,
        "CWE",
        "XCN",
        "Person Performing Study Registration: Assigning Agency Or Department",
      ),
      c(8, 16, "CE", "XCN", "Study Authorizing Provider: Name Context"),
      c(8, 22, "CWE", "XCN", "Study Authorizing Provider: Assigning Jurisdiction"),
      c(8, 23, "CWE", "XCN", "Study Authorizing Provider: Assigning Agency Or Department"),
      f(10, "CE", "Patient Study Eligibility Status"),
      f(12, "CE", "Randomized Study Arm"),
      f(13, "CE", "Stratum for Study Randomization"),
      f(14, "CE", "Patient Evaluability Status"),
      f(16, "CE", "Reason Ended Study"),
    ],
  }),
  CSP: segment({
    chapter: "7",
    fields: 4,
    loci: [f(1, "CE", "Study Phase Identifier"), f(4, "CE", "Study Phase Evaluability")],
  }),
  CSS: segment({
    chapter: "7",
    fields: 3,
    loci: [f(1, "CE", "Study Scheduled Time Point"), f(3, "CE", "Study Quality Control Codes")],
  }),
  OBX: segment({
    chapter: "7,9",
    fields: 25,
    loci: [
      f(3, "CE", "Observation Identifier"),
      f(6, "CE", "Units"),
      f(15, "CE", "Producer's ID"),
      c(16, 16, "CE", "XCN", "Responsible Observer: Name Context"),
      c(16, 22, "CWE", "XCN", "Responsible Observer: Assigning Jurisdiction"),
      c(16, 23, "CWE", "XCN", "Responsible Observer: Assigning Agency Or Department"),
      f(17, "CE", "Observation Method"),
      c(25, 16, "CE", "XCN", "Performing Organization Medical Director: Name Context"),
      c(25, 22, "CWE", "XCN", "Performing Organization Medical Director: Assigning Jurisdiction"),
      c(
        25,
        23,
        "CWE",
        "XCN",
        "Performing Organization Medical Director: Assigning Agency Or Department",
      ),
    ],
  }),
  PID: segment({
    chapter: "3",
    fields: 39,
    loci: [
      c(2, 9, "CWE", "CX", "Patient ID: Assigning Jurisdiction"),
      c(2, 10, "CWE", "CX", "Patient ID: Assigning Agency Or Department"),
      c(3, 9, "CWE", "CX", "Patient Identifier List: Assigning Jurisdiction"),
      c(3, 10, "CWE", "CX", "Patient Identifier List: Assigning Agency Or Department"),
      c(4, 9, "CWE", "CX", "Alternate Patient ID - PID: Assigning Jurisdiction"),
      c(4, 10, "CWE", "CX", "Alternate Patient ID - PID: Assigning Agency Or Department"),
      c(5, 9, "CE", "XPN", "Patient Name: Name Context"),
      c(6, 9, "CE", "XPN", "Mother's Maiden Name: Name Context"),
      c(9, 9, "CE", "XPN", "Patient Alias: Name Context"),
      f(10, "CE", "Race"),
      f(15, "CE", "Primary Language"),
      f(16, "CE", "Marital Status"),
      f(17, "CE", "Religion"),
      c(18, 9, "CWE", "CX", "Patient Account Number: Assigning Jurisdiction"),
      c(18, 10, "CWE", "CX", "Patient Account Number: Assigning Agency Or Department"),
      c(21, 9, "CWE", "CX", "Mother's Identifier: Assigning Jurisdiction"),
      c(21, 10, "CWE", "CX", "Mother's Identifier: Assigning Agency Or Department"),
      f(22, "CE", "Ethnic Group"),
      f(26, "CE", "Citizenship"),
      f(27, "CE", "Veterans Military Status"),
      f(28, "CE", "Nationality"),
      f(35, "CE", "Species Code"),
      f(36, "CE", "Breed Code"),
      f(38, "CE", "Production Class Code"),
      f(39, "CWE", "Tribal Citizenship"),
    ],
  }),
  NK1: segment({
    chapter: "3",
    fields: 39,
    loci: [
      c(2, 9, "CE", "XPN", "NK Name: Name Context"),
      f(3, "CE", "Relationship"),
      f(7, "CE", "Contact Role"),
      c(
        12,
        9,
        "CWE",
        "CX",
        "Next of Kin / Associated Parties Employee Number: Assigning Jurisdiction",
      ),
      c(
        12,
        10,
        "CWE",
        "CX",
        "Next of Kin / Associated Parties Employee Number: Assigning Agency Or Department",
      ),
      f(14, "CE", "Marital Status"),
      f(19, "CE", "Citizenship"),
      f(20, "CE", "Primary Language"),
      f(22, "CE", "Publicity Code"),
      f(25, "CE", "Religion"),
      c(26, 9, "CE", "XPN", "Mother's Maiden Name: Name Context"),
      f(27, "CE", "Nationality"),
      f(28, "CE", "Ethnic Group"),
      f(29, "CE", "Contact Reason"),
      c(30, 9, "CE", "XPN", "Contact Person's Name: Name Context"),
      c(33, 9, "CWE", "CX", "Next of Kin/Associated Party's Identifiers: Assigning Jurisdiction"),
      c(
        33,
        10,
        "CWE",
        "CX",
        "Next of Kin/Associated Party's Identifiers: Assigning Agency Or Department",
      ),
      f(35, "CE", "Race"),
    ],
  }),
  GT1: segment({
    chapter: "6",
    fields: 57,
    loci: [
      c(2, 9, "CWE", "CX", "Guarantor Number: Assigning Jurisdiction"),
      c(2, 10, "CWE", "CX", "Guarantor Number: Assigning Agency Or Department"),
      c(3, 9, "CE", "XPN", "Guarantor Name: Name Context"),
      c(4, 9, "CE", "XPN", "Guarantor Spouse Name: Name Context"),
      f(11, "CE", "Guarantor Relationship"),
      c(16, 9, "CE", "XPN", "Guarantor Employer Name: Name Context"),
      c(19, 9, "CWE", "CX", "Guarantor Employee ID Number: Assigning Jurisdiction"),
      c(19, 10, "CWE", "CX", "Guarantor Employee ID Number: Assigning Agency Or Department"),
      f(23, "CE", "Guarantor Credit Rating Code"),
      f(26, "CE", "Guarantor Charge Adjustment Code"),
      c(27, 5, "CE", "CP", "Guarantor Household Annual Income: Range Units"),
      c(29, 9, "CWE", "CX", "Guarantor Employer ID Number: Assigning Jurisdiction"),
      c(29, 10, "CWE", "CX", "Guarantor Employer ID Number: Assigning Agency Or Department"),
      f(30, "CE", "Guarantor Marital Status Code"),
      f(35, "CE", "Citizenship"),
      f(36, "CE", "Primary Language"),
      f(38, "CE", "Publicity Code"),
      f(41, "CE", "Religion"),
      c(42, 9, "CE", "XPN", "Mother's Maiden Name: Name Context"),
      f(43, "CE", "Nationality"),
      f(44, "CE", "Ethnic Group"),
      c(45, 9, "CE", "XPN", "Contact Person's Name: Name Context"),
      f(47, "CE", "Contact Reason"),
      f(55, "CE", "Guarantor Race"),
    ],
  }),
  IN1: segment({
    chapter: "6",
    fields: 53,
    loci: [
      f(2, "CE", "Insurance Plan ID"),
      c(3, 9, "CWE", "CX", "Insurance Company ID: Assigning Jurisdiction"),
      c(3, 10, "CWE", "CX", "Insurance Company ID: Assigning Agency Or Department"),
      c(6, 9, "CE", "XPN", "Insurance Co Contact Person: Name Context"),
      c(10, 9, "CWE", "CX", "Insured's Group Emp ID: Assigning Jurisdiction"),
      c(10, 10, "CWE", "CX", "Insured's Group Emp ID: Assigning Agency Or Department"),
      c(16, 9, "CE", "XPN", "Name Of Insured: Name Context"),
      f(17, "CE", "Insured's Relationship To Patient"),
      c(30, 16, "CE", "XCN", "Verification By: Name Context"),
      c(30, 22, "CWE", "XCN", "Verification By: Assigning Jurisdiction"),
      c(30, 23, "CWE", "XCN", "Verification By: Assigning Agency Or Department"),
      c(37, 5, "CE", "CP", "Policy Deductible: Range Units"),
      c(38, 5, "CE", "CP", "Policy Limit - Amount: Range Units"),
      c(40, 5, "CE", "CP", "Room Rate - Semi-Private: Range Units"),
      c(41, 5, "CE", "CP", "Room Rate - Private: Range Units"),
      f(42, "CE", "Insured's Employment Status"),
      c(49, 9, "CWE", "CX", "Insured's ID Number: Assigning Jurisdiction"),
      c(49, 10, "CWE", "CX", "Insured's ID Number: Assigning Agency Or Department"),
    ],
  }),
  IN2: segment({
    chapter: "6",
    fields: 72,
    loci: [
      c(1, 9, "CWE", "CX", "Insured's Employee ID: Assigning Jurisdiction"),
      c(1, 10, "CWE", "CX", "Insured's Employee ID: Assigning Agency Or Department"),
      c(3, 16, "CE", "XCN", "Insured's Employer's Name and ID: Name Context"),
      c(3, 22, "CWE", "XCN", "Insured's Employer's Name and ID: Assigning Jurisdiction"),
      c(3, 23, "CWE", "XCN", "Insured's Employer's Name and ID: Assigning Agency Or Department"),
      c(7, 9, "CE", "XPN", "Medicaid Case Name: Name Context"),
      c(9, 9, "CE", "XPN", "Military Sponsor Name: Name Context"),
      f(11, "CE", "Dependent Of Military Recipient"),
      c(22, 9, "CE", "XPN", "Special Coverage Approval Name: Name Context"),
      c(25, 9, "CWE", "CX", "Payor ID: Assigning Jurisdiction"),
      c(25, 10, "CWE", "CX", "Payor ID: Assigning Agency Or Department"),
      c(26, 9, "CWE", "CX", "Payor Subscriber ID: Assigning Jurisdiction"),
      c(26, 10, "CWE", "CX", "Payor Subscriber ID: Assigning Agency Or Department"),
      f(33, "CE", "Citizenship"),
      f(34, "CE", "Primary Language"),
      f(36, "CE", "Publicity Code"),
      f(39, "CE", "Religion"),
      c(40, 9, "CE", "XPN", "Mother's Maiden Name: Name Context"),
      f(41, "CE", "Nationality"),
      f(42, "CE", "Ethnic Group"),
      f(43, "CE", "Marital Status"),
      c(49, 9, "CE", "XPN", "Employer Contact Person Name: Name Context"),
      c(52, 9, "CE", "XPN", "Insured's Contact Person's Name: Name Context"),
      c(61, 9, "CWE", "CX", "Patient Member Number: Assigning Jurisdiction"),
      c(61, 10, "CWE", "CX", "Patient Member Number: Assigning Agency Or Department"),
      f(62, "CE", "Guarantor's Relationship To Insured"),
      f(65, "CE", "Military Handicapped Program"),
      f(71, "CE", "Race"),
      f(72, "CE", "CMS Patient's Relationship to Insured"),
    ],
  }),
});

/**
 * The segments {@link HL7_CODED_LOCI} must cover: the passed-through segments and the mapped ones.
 *
 * @internal
 */
export const HL7_CODED_LOCI_DOMAIN: ReadonlySet<string> = new Set<string>([
  ...HL7_PASSED_THROUGH_SEGMENTS,
  "PID",
  "NK1",
  "GT1",
  "IN1",
  "IN2",
]);
