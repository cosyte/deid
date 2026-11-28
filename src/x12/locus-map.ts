/**
 * The **X12 locus map**: the cited table of *where* the 18 HIPAA Safe Harbor identifier categories
 * live in the `@cosyte/x12` structural model, per segment. This is the consumer-tier thesis applied to
 * HIPAA 005010 EDI: PHI is located **structurally at the parser's loci** (segment id +
 * 1-indexed element position), never by regex over the raw bytes. A name is at `NM1-03..07` because
 * the X12 TR3 says so, not because a string "looked like" a name.
 *
 * X12 is a flat, ordered segment stream (Interchange → Group → Transaction → Segment); loops (HL
 * hierarchical levels: subscriber 2000B/2010BA, patient 2000C/2010CA) are implicit. The map is
 * therefore expressed **per segment id** plus two **qualifier classifiers** that route an identifier by
 * its own qualifier element: the structural, parser-typed way to tell an SSN from a member id from a
 * provider NPI, independent of loop position:
 *
 * - **{@link classifyNm1Entity}**: the `NM1-01` entity-identifier code decides whether an `NM1` names a
 *   party §164.514(b)(2)(i) reaches (subscriber / patient / dependent, **and the individual's employer**
 *   → scrub name + id) or a **recognized provider / organization** the clause does not reach (retained
 *   as non-patient identity, mirroring the HL7 adapter's retention of provider segments; the role code
 *   it was classified on is recorded at the party's locus, so the retention is auditable). An
 *   **unrecognized** entity code **fails closed**: its name and id are blocked, because an unknown
 *   entity could be the patient.
 * - **{@link classifyRefQualifier}**: the `REF-01` qualifier decides whether `REF-02` is a **patient
 *   identifier** (SSN removed; member / subscriber / group / medical-record pseudonymized) or a
 *   **recognized administrative / provider reference** (payer claim-control number, provider tax id,
 *   prior-authorization number → retained). An **unrecognized** qualifier **fails closed** (blocked):
 *   the direct implementation of Safe Harbor category (R) for the "unusual REF qualifier" attack.
 *
 * Every **code position** these classifiers read (`NM1-01` / `N1-01`, `NM1-08` / `N1-03`, `REF-01`) and
 * the `N4` state and country are kept only when they hold a recognized code, exactly as written (see
 * {@link isRecognizedX12Code}): a code the complete 005010 code list of the position's data element
 * holds (`../generated/x12-code-lists.js`). A classifier reads such a code only after it passed that check. A real code
 * a classifier has no route for is kept, and the party's name and identifier, or the reference's value,
 * fail closed, because the code alone does not say whose they are. Anything that is not a code for the
 * element fails closed too, the code position included: a missing element separator shifts an
 * identifier left by one position, and a code position must never carry it out in the clear. Every
 * other position is decided by the shape it expects (see `./element-shapes.js`), and a position no rule
 * or shape names is removed.
 *
 * Address (`N3` / `N4`), telecom (`PER`), and demographic date (`DMG-02`) loci are handled **universally**
 * (regardless of which loop's entity they belong to): a street / city / phone / date-of-birth is removed
 * or generalized wherever it sits. This is the fail-closed choice: it cannot miss a patient address by
 * mis-tracking an implicit loop boundary; it over-generalizes a *provider's* address instead, which is
 * safe (a provider address is never clinical data, so the over-scrub guard is untouched).
 *
 * Element positions are grounded in the HIPAA 005010 TR3 segment definitions (NM1, N3, N4, DMG, PER,
 * REF, DTP, DTM, CLM, CLP) and verified against the sibling `@cosyte/x12` transaction walkers.
 *
 * @packageDocumentation
 */

import { SAFE_HARBOR_CATEGORIES, type SafeHarborCategory } from "../categories.js";
import { x12CodeList } from "../generated/x12-code-lists.js";
import { COUNTRY_CODES, STATE_OR_PROVINCE_CODES } from "./element-shapes.js";
import {
  classifyPartyRole,
  type PartyRoleClassification,
  type PartyRoleTable,
} from "../party-role.js";

const C = SAFE_HARBOR_CATEGORIES;

/**
 * How the extractor turns a mapped X12 element into a locus and how the applier rewrites it:
 *
 * - `redact`: a whole-element direct identifier with no analytic value (a name component, a telecom
 *   number, a street line). The element is cleared to `""`.
 * - `date`: an element carrying a date/time (DOB, service/adjudication date). Generalized to year.
 * - `zip`: an element carrying a postal code (`N4-03`). Generalized to the safe 3-digit form.
 * - `id`: an element carrying an identifier value, its Safe Harbor category resolved **per element**
 *   from a sibling qualifier element via {@link classifyRefQualifier} / {@link classifyNm1Entity}: SSN
 *   removed, member / subscriber / account pseudonymized to a consistent surrogate.
 * - `block`: a geographic or unclassified value with no clean structured generalization (a city name,
 *   an unknown-entity name). Fails **closed**: removed and recorded as category (R), never passed
 *   through.
 */
export type X12ElementMode = "redact" | "date" | "zip" | "id" | "block";

/**
 * A mapped PHI-bearing element within a segment: the 1-indexed element position and how to handle it.
 * A discriminated union on {@link X12ElementMode}: a `block` rule carries **no** category (it fails
 * closed as (R)); every other mode **requires** its Safe Harbor category, so the extractor never has to
 * guard a missing category at a non-block locus.
 */
export type X12ElementRule =
  | {
      /** 1-based X12 element position (e.g. `1` for `N3-01`). */
      readonly element: number;
      /** Fail-closed removal, no category (recorded as (R)). */
      readonly mode: "block";
      readonly category?: undefined;
    }
  | {
      /** 1-based X12 element position (e.g. `3` for `NM1-03`). */
      readonly element: number;
      /** A category-driven transform (redact / date / zip / id). */
      readonly mode: Exclude<X12ElementMode, "block">;
      /** The Safe Harbor category driving the transform. */
      readonly category: SafeHarborCategory;
      /**
       * For `date` elements only: `true` when the element is a **date of birth**, so a year that shows
       * an age over 89 is removed rather than kept (see `GenericLocus.dateOfBirth`).
       */
      readonly dateOfBirth?: boolean;
    };

/**
 * The **provider / organization** `NM1-01` entity-identifier codes whose name and identifiers are
 * **retained**: they are the transaction's providers, payers, facilities, submitters, and receivers,
 * not the individual, a relative, an employer or a household member, so their identity is not the
 * individual's Safe Harbor PHI (the X12 analogue of the HL7 adapter retaining `ROL` / `STF` / `PRD`
 * provider segments untouched). Grounded in the HIPAA 005010 TR3 entity-identifier code list (X12
 * element 98).
 *
 * **The employer (`36`) is deliberately NOT on this list.** §164.514(b)(2)(i) removes the identifiers
 * "of the individual **or of relatives, employers, or household members** of the individual", so an
 * employer party is a Safe Harbor subject however organisational it looks: see
 * {@link EMPLOYER_ENTITY_CODES}. Nor is any code a 005010 TR3 uses for a party that can be the
 * individual or a person around them: the other insured (`GB`), the responsible persons of the 834, and
 * the 834 drop-off location (`45`), whose name is a person's. Every code here names a provider, a
 * payer, a facility, an administrator, a clearinghouse, a broker, a vendor or a transmitting party.
 *
 * @example
 * ```ts
 * import { PROVIDER_ENTITY_CODES } from "@cosyte/deid/x12";
 *
 * PROVIDER_ENTITY_CODES.has("85"); // => true  (billing provider, retained)
 * PROVIDER_ENTITY_CODES.has("QC"); // => false (patient, scrubbed)
 * PROVIDER_ENTITY_CODES.has("36"); // => false (employer: a Safe Harbor subject, scrubbed)
 * ```
 */
export const PROVIDER_ENTITY_CODES: ReadonlySet<string> = new Set<string>([
  "85", // Billing Provider
  "87", // Pay-to Provider
  "82", // Rendering Provider
  "77", // Service Facility Location
  "FA", // Facility
  "80", // Hospital
  "71", // Attending Provider
  "72", // Operating Physician
  "73", // Other Physician (Operating)
  "DN", // Referring Provider
  "DK", // Ordering Provider
  "DQ", // Supervising Provider
  "P3", // Primary Care Provider
  "1P", // Provider
  "SJ", // Service Provider
  "DD", // Assistant Surgeon
  "PR", // Payer
  "PE", // Payee
  "2B", // Third-Party Administrator
  "40", // Receiver
  "41", // Submitter
  "TT", // Transfer To
  "GP", // Gateway Provider
  "AY", // Clearinghouse
  "QB", // Purchase Service Provider (837P)
  "X3", // Utilization Management Organization (278)
  "AAJ", // Admitting Services (278)
  "G3", // Clinic (278)
  "QV", // Group Practice (278)
  "13", // Contracted Service Provider (271)
  "1I", // Preferred Provider Organization (271)
  "PRP", // Primary Payer (271)
  "SEP", // Secondary Payer (271)
  "TTP", // Tertiary Payer (271)
  "VN", // Vendor (271)
  "IN", // Insurer (834)
  "TV", // Third Party Administrator (834)
  "BO", // Broker or Sales Office (834)
  "Y2", // Managed Care Organization (834)
]);

/**
 * The **patient-side individual** `NM1-01` entity-identifier codes whose name and identifiers are
 * **scrubbed**: the subscriber / insured, the patient, the dependent, and the responsible party are
 * the covered individual and their relatives. Grounded in the HIPAA 005010 TR3 entity-identifier
 * code list (X12 element 98).
 *
 * The list is every code a 005010 TR3 uses for a party that is the individual, a relative, a household
 * member or another person standing for the individual (a guardian, a responsible person, the other
 * insured), and the locations that can be the individual's own.
 *
 * @example
 * ```ts
 * import { PATIENT_ENTITY_CODES } from "@cosyte/deid/x12";
 *
 * PATIENT_ENTITY_CODES.has("IL"); // => true  (insured / subscriber, scrubbed)
 * ```
 */
export const PATIENT_ENTITY_CODES: ReadonlySet<string> = new Set<string>([
  "IL", // Insured or Subscriber
  "QC", // Patient
  "03", // Dependent
  "QD", // Responsible Party
  "GD", // Guardian
  "74", // Corrected Insured
  "S1", // Insured (secondary); Parent (834)
  "S3", // Legal Representative; Custodial Parent (834)
  // The 834 and 271 member-side parties: the individual's prior name and mailing address, and the
  // relatives, household members and representatives the TR3s name.
  "70", // Prior Incorrect Insured
  "31", // Postal Mailing Address
  "E1", // Person or Other Entity Legally Responsible for a Child
  "EI", // Executor of Estate
  "EXS", // Ex-spouse
  "J6", // Power of Attorney
  "LR", // Legal Representative
  "TZ", // Significant Other
  "X4", // Spouse
  "6Y", // Case Manager (834 responsible person)
  "9K", // Key Person (834 responsible person)
  // The other insured: the 835 Other Subscriber and the 834 responsible person.
  "GB", // Other Insured
  // The ambulance pick-up and drop-off locations (837) are commonly the individual's residence, and the
  // 834 drop-off location names a person.
  "45", // Drop-off Location
  "PW", // Pickup Address
]);

/**
 * The **employer** `NM1-01` / `N1-01` entity-identifier codes. §164.514(b)(2)(i) removes the identifiers
 * "of the individual **or of relatives, employers, or household members** of the individual", so the
 * individual's employer is inside the removal list even though the party is an organisation: its name
 * components and identifiers are transformed on exactly the same footing as a patient-side party's.
 * Grounded in the HIPAA 005010 TR3 entity-identifier code list (X12 element 98).
 *
 * @example
 * ```ts
 * import { EMPLOYER_ENTITY_CODES } from "@cosyte/deid/x12";
 *
 * EMPLOYER_ENTITY_CODES.has("36"); // => true (employer: a Safe Harbor subject, scrubbed)
 * ```
 */
export const EMPLOYER_ENTITY_CODES: ReadonlySet<string> = new Set<string>([
  "36", // Employer (the individual's employer: §164.514(b)(2)(i) names it)
  "P5", // Plan Sponsor (271, 834): in practice the individual's employer, so on the same footing
  "M8", // Educational Institution (834): the school a dependent attends, removed like an employer
]);

/**
 * The entity-identifier codes whose **meaning changes by transaction set**: in the set named, the code
 * is the individual's employer, whatever element 98 calls it elsewhere. Keyed by `ST-01`.
 *
 * - `820` (005010X218, the payroll-deducted and other group premium payment): `PR` is the premium payer
 *   of 1000B, the employer of the individuals the payment lists in 2000B. Everywhere else a `PR` party
 *   is a health plan, which the scope clause does not reach.
 *
 * The other sets were checked for the same: in the 837, 835, 270 / 271, 276 / 277, 277CA, 278, 834 and
 * 999 TR3s, each code on {@link PROVIDER_ENTITY_CODES} names a provider, payer, facility, administrator,
 * clearinghouse, broker, vendor or transmitting party in every set that uses it.
 *
 * @example
 * ```ts
 * import { EMPLOYER_ENTITY_CODES_BY_SET } from "@cosyte/deid/x12";
 *
 * EMPLOYER_ENTITY_CODES_BY_SET["820"]?.has("PR"); // => true (the premium payer: the employer)
 * ```
 */
export const EMPLOYER_ENTITY_CODES_BY_SET: Readonly<Record<string, ReadonlySet<string>>> =
  Object.freeze({
    "820": new Set<string>(["PR"]),
  });

/**
 * The X12 **party-role table**: which side of §164.514(b)(2)(i)'s scope clause an `NM1-01` / `N1-01`
 * entity-identifier code puts a party on. The subject side is the individual and their relatives
 * ({@link PATIENT_ENTITY_CODES}) together with their employer ({@link EMPLOYER_ENTITY_CODES}); the
 * outside side is {@link PROVIDER_ENTITY_CODES}. Anything on neither list fails closed.
 */
const X12_PARTY_ROLES: PartyRoleTable = Object.freeze({
  subject: new Set<string>([...PATIENT_ENTITY_CODES, ...EMPLOYER_ENTITY_CODES]),
  outside: PROVIDER_ENTITY_CODES,
});

/** How an `NM1` segment is classified for de-identification. */
export type Nm1Disposition = "patient" | "employer" | "provider" | "unknown";

/**
 * Run the shared **party-role test** over an `NM1-01` / `N1-01` entity-identifier code (X12 element 98):
 * the same test the HL7 v2 adapter applies to an organisation-typed party position. A recognized role
 * comes back with the code from this library's own table, which is what a retained party's manifest row
 * records; an unrecognized one comes back `unknown` and carries no code.
 *
 * A code whose meaning changes by transaction set ({@link EMPLOYER_ENTITY_CODES_BY_SET}) is read in the
 * set it sits in: given `"820"`, `PR` is the employer, a Safe Harbor subject.
 *
 * @param entityCode - The `NM1-01` / `N1-01` entity-identifier code (e.g. `"IL"`, `"36"`, `"85"`).
 * @param transactionSetId - The `ST-01` of the transaction set the party sits in, when known.
 * @returns Which side of the scope clause the role places the party on.
 * @example
 * ```ts
 * import { classifyNm1Party } from "@cosyte/deid/x12";
 *
 * classifyNm1Party("36"); // => { scope: "safe-harbor-subject", roleCode: "36" }
 * classifyNm1Party("85"); // => { scope: "outside-scope", roleCode: "85" }
 * classifyNm1Party("PR", "820"); // => { scope: "safe-harbor-subject", roleCode: "PR" }
 * ```
 */
export function classifyNm1Party(
  entityCode: string,
  transactionSetId?: string,
): PartyRoleClassification {
  const employer =
    transactionSetId !== undefined && Object.hasOwn(EMPLOYER_ENTITY_CODES_BY_SET, transactionSetId)
      ? EMPLOYER_ENTITY_CODES_BY_SET[transactionSetId]
      : undefined;
  if (employer?.has(entityCode) === true) {
    return { scope: "safe-harbor-subject", roleCode: entityCode };
  }
  return classifyPartyRole(entityCode, X12_PARTY_ROLES);
}

/**
 * Classify an `NM1` from its `NM1-01` entity-identifier code (X12 element 98): a **patient-side**
 * individual (scrub name + id), the individual's **employer** (scrubbed on the same footing, because
 * §164.514(b)(2)(i) names employers), a recognized **provider / organization** (retain), or an
 * **unknown** entity (fail closed, block name + id, because an unrecognized entity could be the
 * patient). This is the structural, parser-typed inversion of a shape guess: an `NM1` is the patient's
 * because the TR3 entity code says so, never because a string "looked like" a name.
 *
 * @param entityCode - The `NM1-01` entity-identifier code (e.g. `"IL"`, `"QC"`, `"36"`, `"85"`).
 * @param transactionSetId - The `ST-01` of the transaction set the party sits in, when known: a code
 *   whose meaning changes by set ({@link EMPLOYER_ENTITY_CODES_BY_SET}) is read in that set.
 * @returns The disposition governing how the name and id elements are handled.
 * @example
 * ```ts
 * import { classifyNm1Entity } from "@cosyte/deid/x12";
 *
 * classifyNm1Entity("QC"); // => "patient"
 * classifyNm1Entity("36"); // => "employer" (scrubbed like a patient-side party)
 * classifyNm1Entity("85"); // => "provider"
 * classifyNm1Entity("ZZ"); // => "unknown"  (fails closed)
 * classifyNm1Entity("PR", "820"); // => "employer" (the 820 premium payer)
 * ```
 */
export function classifyNm1Entity(entityCode: string, transactionSetId?: string): Nm1Disposition {
  const party = classifyNm1Party(entityCode, transactionSetId);
  if (party.scope === "unknown") return "unknown";
  if (party.scope === "outside-scope") return "provider";
  if (EMPLOYER_ENTITY_CODES.has(party.roleCode)) return "employer";
  return PATIENT_ENTITY_CODES.has(party.roleCode) ? "patient" : "employer";
}

/**
 * Resolve the Safe Harbor category for an `NM1-09` identifier from its `NM1-08` identification-code
 * qualifier (X12 element 66): `34` is an **SSN** (removed); `MI` / `II` / `MC` / `MA` / `MB` denote a
 * **member / beneficiary** number (pseudonymized); an **unrecognized** qualifier returns `undefined`,
 * which the extractor turns into a fail-closed block (an unknown identifier at a patient locus is
 * category (R)). A provider `NM1` never reaches here: it is retained whole.
 *
 * @param qualifier - The `NM1-08` identification-code qualifier.
 * @returns The resolved Safe Harbor category, or `undefined` to force a fail-closed block.
 * @example
 * ```ts
 * import { categoryForNm1IdQualifier } from "@cosyte/deid/x12";
 *
 * categoryForNm1IdQualifier("34"); // => "SSN"
 * categoryForNm1IdQualifier("MI"); // => "HEALTH_PLAN_BENEFICIARY"
 * ```
 */
export function categoryForNm1IdQualifier(qualifier: string): SafeHarborCategory | undefined {
  switch (qualifier.toUpperCase()) {
    case "34": // Social Security Number
      return C.SSN;
    case "MI": // Member Identification Number
    case "II": // Standard Unique Health Identifier for each Individual
    case "MC": // Medicaid / Medicare
    case "MA": // Medicare
    case "MB": // Member (alt)
    case "C": // Insured's Changed Unique Identification Number
    case "ZZ": // Mutually defined (member context), conservative: treat as member id
      return C.HEALTH_PLAN_BENEFICIARY;
    default:
      return undefined; // fail closed
  }
}

/** How a `REF` value is classified for de-identification. */
export type RefDisposition =
  | { readonly kind: "phi"; readonly category: SafeHarborCategory }
  | { readonly kind: "retain" }
  | { readonly kind: "block" };

/**
 * The `REF-01` qualifiers whose `REF-02` value is a **patient / member identifier**: removed (SSN) or
 * pseudonymized (member / subscriber / group / medical-record). Grounded in the HIPAA 005010 TR3
 * reference-identification qualifier list (X12 element 128).
 */
const REF_PHI_QUALIFIERS: Readonly<Record<string, SafeHarborCategory>> = {
  SY: C.SSN, // Social Security Number
  "1W": C.HEALTH_PLAN_BENEFICIARY, // Member Identification Number
  "0F": C.HEALTH_PLAN_BENEFICIARY, // Subscriber Number
  "1L": C.HEALTH_PLAN_BENEFICIARY, // Group or Policy Number
  IG: C.HEALTH_PLAN_BENEFICIARY, // Insurance Policy Number
  EA: C.MRN, // Medical Record Identification Number
  "23": C.ACCOUNT, // Client Number
  "6P": C.HEALTH_PLAN_BENEFICIARY, // Group Number
  "1H": C.HEALTH_PLAN_BENEFICIARY, // CHAMPUS/TRICARE Identification Number, the individual's beneficiary id
  EJ: C.ACCOUNT, // Patient Account Number (271, 276/277, 278)
  F6: C.HEALTH_PLAN_BENEFICIARY, // Health Insurance Claim (HIC) Number (271, 834)
  NQ: C.HEALTH_PLAN_BENEFICIARY, // Medicaid Recipient Identification Number (271)
  Q4: C.HEALTH_PLAN_BENEFICIARY, // Prior Identifier Number (271, 834)
  HJ: C.HEALTH_PLAN_BENEFICIARY, // Identity Card Number (271)
  GH: C.HEALTH_PLAN_BENEFICIARY, // Identification Card Serial Number (271)
  "49": C.HEALTH_PLAN_BENEFICIARY, // Family Unit Number (271)
  "3H": C.HEALTH_PLAN_BENEFICIARY, // Case Number (271, 834)
  "38": C.HEALTH_PLAN_BENEFICIARY, // Master Policy Number (834)
  ABB: C.OTHER_UNIQUE_ID, // Personal ID Number (834)
  "4A": C.OTHER_UNIQUE_ID, // Personal Identification Number (834)
  "28": C.OTHER_UNIQUE_ID, // Employee Identification Number (835)
};

/**
 * The `REF-01` qualifiers whose `REF-02` value is a **recognized administrative / provider reference**:
 * a payer claim-control number, a provider tax / license / commercial id, a prior-authorization or
 * referral number, a location number. These are not the patient's identifiers and carry no clinical
 * meaning to destroy, so they are **retained** (the over-scrub guard for X12 references). Grounded in
 * the HIPAA 005010 TR3 reference-identification qualifier list (X12 element 128).
 */
const REF_RETAIN_QUALIFIERS: ReadonlySet<string> = new Set<string>([
  "F8", // Original Reference Number / Payer Claim Control Number
  "D9", // Claim Number
  "6R", // Provider Control Number (line item control number)
  "EI", // Employer's Identification Number (EIN)
  "TJ", // Federal Taxpayer's Identification Number
  "2U", // Payer Identification Number
  "G1", // Prior Authorization Number
  "9F", // Referral Number
  "BB", // Authorization Number
  "G3", // Predetermination of Benefits Identification Number
  "1G", // Provider UPIN Number
  "1J", // Facility ID Number
  "0B", // State License Number
  "G2", // Provider Commercial Number
  "LU", // Location Number
  "N5", // Provider Plan Network Identification Number
  "N7", // Facility Network Identification Number
  "1B", // Blue Shield Provider Number
  "1C", // Medicare Provider Number
  "1D", // Medicaid Provider Number
  "FY", // Claim Office Number
  "PQ", // Payee Identification
  "RB", // Rate Code Number
  "EO", // Submitter Identification Number
  "4N", // Special Payment Reference Number
  "1K", // Payer's Claim Number (276/277, 835)
  "BLT", // Billing Type (276/277)
  "FJ", // Line Item Control Number (276/277)
  "9A", // Repriced Claim Reference Number (837, 835)
  "9C", // Adjusted Repriced Claim Reference Number (837, 835)
  "X4", // Clinical Laboratory Improvement Amendment Number (837P)
  "EW", // Mammography Certification Number (837P)
  "F5", // Medicare Version Code (837)
  "P4", // Project Code (837)
  "T4", // Signal Code (837)
  "LX", // Qualified Products List (837)
  "1A", // Blue Cross Provider Number (835)
  "D3", // National Council for Prescription Drug Programs Pharmacy Number (835)
  "HPI", // Centers for Medicare and Medicaid Services National Provider Identifier (835)
  "NF", // National Association of Insurance Commissioners Code (835)
  "EV", // Receiver Identification Number (835)
  "0K", // Policy Form Identifying Number (835)
  "APC", // Ambulatory Payment Classification (835)
  "1S", // Ambulatory Patient Group Number (835)
]);

/**
 * Classify a `REF` from its `REF-01` qualifier (X12 element 128): a **patient identifier** (SSN removed;
 * member / subscriber / group / medical-record pseudonymized), a recognized **administrative /
 * provider reference** (retained), or an **unrecognized** qualifier (fail closed, blocked). Blocking
 * the unknown qualifier is the direct implementation of Safe Harbor category (R): a value the map
 * cannot positively classify as safe at an identifier-bearing locus is treated as a candidate
 * identifier and removed, never passed through.
 *
 * @param qualifier - The `REF-01` reference-identification qualifier.
 * @returns The disposition governing how `REF-02` is handled.
 * @example
 * ```ts
 * import { classifyRefQualifier } from "@cosyte/deid/x12";
 *
 * classifyRefQualifier("SY"); // => { kind: "phi", category: "SSN" }
 * classifyRefQualifier("F8"); // => { kind: "retain" }
 * classifyRefQualifier("ZZ"); // => { kind: "block" }  (unknown → fail closed)
 * ```
 */
export function classifyRefQualifier(qualifier: string): RefDisposition {
  const q = qualifier.toUpperCase();
  const phi = REF_PHI_QUALIFIERS[q];
  if (phi !== undefined) return { kind: "phi", category: phi };
  if (REF_RETAIN_QUALIFIERS.has(q)) return { kind: "retain" };
  return { kind: "block" };
}

/**
 * The **code positions** the rules read and keep, each with the code list it is checked against: the
 * complete 005010 code list of the entity identifier code (`NM1-01`, `N1-01`, element 98), the
 * identification code qualifier (`NM1-08`, `N1-03`, element 66) and the reference identification
 * qualifier (`REF-01`, element 128), and the state and country the geographic sweep keeps (`N4-02`,
 * `N4-04`). Keyed `<segment id>-<element>`.
 */
const X12_CODE_LISTS: ReadonlyMap<string, ReadonlySet<string>> = new Map<
  string,
  ReadonlySet<string>
>([
  ["NM1-1", x12CodeList("98")],
  ["NM1-8", x12CodeList("66")],
  ["N1-1", x12CodeList("98")],
  ["N1-3", x12CodeList("66")],
  ["REF-1", x12CodeList("128")],
  ["N4-2", STATE_OR_PROVINCE_CODES],
  ["N4-4", COUNTRY_CODES],
]);

/**
 * `true` when `value` is a code the position's list holds, **exactly as written**: no trimming and no
 * case folding, because a qualifier the standard spells in upper case and a sender wrote some other
 * way is a value we cannot vouch for. A position with no list recognizes nothing. The extractor keeps a
 * recognized code where it is and removes and records anything else (fail closed), so an identifier
 * shifted into a code position by a missing element separator never leaves in the clear. A recognized
 * code is not a route: a real code no classifier routes on keeps its place, and what it qualifies fails
 * closed.
 *
 * @param segId - The segment id, e.g. `NM1`.
 * @param element - The 1-based element position, e.g. `8` for `NM1-08`.
 * @param value - The element's value as the parser decoded it.
 * @returns Whether the value is a recognized code for that position.
 * @internal
 */
export function isRecognizedX12Code(segId: string, element: number, value: string): boolean {
  const codes = X12_CODE_LISTS.get(`${segId}-${String(element)}`);
  return codes !== undefined && codes.has(value);
}

/**
 * The universal (loop-independent) segment element rules: applied to every occurrence of these
 * segments regardless of which loop's entity they belong to. `NM1`, `REF`, `CLM`, and `CLP` are handled
 * by dedicated logic (entity / qualifier classification) in the extractor and are not listed here.
 *
 * - `N3`, Address Information: both address lines removed (street PHI, no clean generalization).
 * - `N4`, Geographic Location: city removed, ZIP generalized to 3 digits; state / country retained.
 * - `DMG`, Demographic Information: `DMG-02` date of birth generalized to year, or removed when the
 *   year shows an age over 89 (only ever the
 *   individual's: `DMG` appears solely in member loops), when it is a valid date in the `DMG-01` format;
 *   `DMG-03` gender retained when it is a gender code.
 * - `PER`, Administrative Communications Contact: contact name and every communication number removed;
 *   the function and qualifier codes retained when they are codes.
 * - `DTP`, Date or Time Period: `DTP-03` date value generalized to year (a date of the individual's
 *   care under §164.514(b)(2)(i)(C)) when it is a valid date in the `DTP-02` format, removed otherwise
 *   (a `TM` time of day included); qualifier / format retained when they are codes.
 * - `DTM`, Date/Time Reference (835): `DTM-02` date value generalized to year when it is a valid date.
 * - `SBR`, Subscriber Information: `SBR-03` Insured Group or Policy Number **pseudonymized** (a health
 *   plan beneficiary number, the same identifier `REF*1L` / `REF*6P` / NCPDP `301-C1` carry; when
 *   `SBR-02 = 18` the subscriber *is* the patient), `SBR-04` Insured Group Name **removed** (an employer /
 *   group name: Safe Harbor removes the individual's employer). The relationship / filing codes
 *   (`SBR-01/02/05/09`) are retained when they are codes.
 *
 * Any other position of these segments, and any value of the wrong shape at a retained one, is removed
 * and recorded.
 *
 * @example
 * ```ts
 * import { X12_UNIVERSAL_SEGMENT_RULES } from "@cosyte/deid/x12";
 *
 * X12_UNIVERSAL_SEGMENT_RULES.N4?.find((r) => r.element === 3)?.mode; // => "zip"
 * ```
 */
export const X12_UNIVERSAL_SEGMENT_RULES: Readonly<Record<string, readonly X12ElementRule[]>> =
  Object.freeze({
    SBR: [
      { element: 3, mode: "id", category: C.HEALTH_PLAN_BENEFICIARY }, // SBR-03 Group / Policy Number
      { element: 4, mode: "redact", category: C.NAMES }, // SBR-04 Insured Group Name (employer/plan)
    ],
    N3: [
      // Street lines are geographic PHI with no clean structured generalization: removed (fail closed,
      // category (R)), never generalized: a street number ("100 MAIN ST") would survive a ZIP-style
      // digit reduction, so it must be blocked outright, exactly as the city (N4-01) is.
      { element: 1, mode: "block" }, // N3-01 Address Line 1
      { element: 2, mode: "block" }, // N3-02 Address Line 2
    ],
    N4: [
      { element: 1, mode: "block" }, // N4-01 City (geographic, no clean generalization → removed)
      { element: 3, mode: "zip", category: C.GEOGRAPHIC }, // N4-03 Postal Code → 3-digit
    ],
    DMG: [
      { element: 2, mode: "date", category: C.DATES, dateOfBirth: true }, // DMG-02 Date of Birth → year
    ],
    PER: [
      { element: 2, mode: "redact", category: C.NAMES }, // PER-02 Name
      { element: 4, mode: "redact", category: C.PHONE }, // PER-04 Communication Number
      { element: 6, mode: "redact", category: C.PHONE }, // PER-06 Communication Number
      { element: 8, mode: "redact", category: C.PHONE }, // PER-08 Communication Number
    ],
    DTP: [
      { element: 3, mode: "date", category: C.DATES }, // DTP-03 Date/Time Value → year
    ],
    DTM: [
      { element: 2, mode: "date", category: C.DATES }, // DTM-02 Date → year
    ],
  });

/**
 * The X12 segments carrying **free-form human message text** and the 1-indexed element(s) that hold it:
 * blocked by default, the exact inverse of a naive scrub and the analogue of the HL7
 * adapter's `OBX-5`/`NTE` fail-closed default and the NCPDP adapter's `544-FY`/`504-F4`/`526-FQ` blocks.
 * Free text can carry any of the 18 categories in prose (a name, a DOB, an MRN in a note), so it is
 * removed, never passed through. The segment's other (coded) elements are retained (the over-scrub
 * guard): only the free-text element is blocked.
 *
 * - `MSG-01`: Message Text (271/278 free-form message).
 * - `III-04`: Free-Form Message Text (eligibility/benefit Information segment; `III-01..03` are codes).
 * - `K3-01`: File Information (free-form record).
 * - `NTE-02`: Description (a claim note; `NTE-01` is a coded note-reference).
 *
 * @example
 * ```ts
 * import { X12_FREE_TEXT_ELEMENTS } from "@cosyte/deid/x12";
 *
 * X12_FREE_TEXT_ELEMENTS.MSG; // => [1]
 * ```
 */
export const X12_FREE_TEXT_ELEMENTS: Readonly<Record<string, readonly number[]>> = Object.freeze({
  MSG: [1],
  III: [4],
  K3: [1],
  NTE: [2],
});

/**
 * The **geographic** segments (`N3` address lines, `N4` city/state/ZIP) whose *unmapped* elements must
 * **fail closed**, unlike the demographic segments (`DMG`/`PER`), a geographic segment can carry an
 * un-enumerated location identifier (`N4-06` Location Identifier could be a county / geocode). So for
 * these segments the extractor blocks any populated element that is neither a mapped rule nor on the
 * per-segment {@link X12_GEO_RETAIN_ELEMENTS} safe list, rather than retaining it. `N3` retains nothing
 * (both lines are removed); `N4` retains only the state and country (the Safe Harbor geographic level
 * that is kept), so the city, ZIP, and any finer location identifier are handled or blocked.
 */
export const X12_GEO_SEGMENTS: ReadonlySet<string> = new Set<string>(["N3", "N4"]);

/**
 * The `N3` / `N4` element positions that are recognized **non-identifying** geography and are retained:
 * `N4-02` (state) and `N4-04` (country). Every other populated element of a geographic segment is either
 * a mapped rule (city removed, ZIP generalized) or an unmapped element that **fails closed** (blocked).
 *
 * @example
 * ```ts
 * import { X12_GEO_RETAIN_ELEMENTS } from "@cosyte/deid/x12";
 *
 * X12_GEO_RETAIN_ELEMENTS.N4?.has(2); // => true  (state, retained)
 * X12_GEO_RETAIN_ELEMENTS.N4?.has(6); // => false (a location identifier, blocked)
 * ```
 */
export const X12_GEO_RETAIN_ELEMENTS: Readonly<Record<string, ReadonlySet<number>>> = Object.freeze(
  {
    N3: new Set<number>(),
    N4: new Set<number>([2, 4]),
  },
);

/**
 * Segments whose `-01` element is a **patient account / control number** (Safe Harbor category (J)),
 * pseudonymized to a consistent surrogate so claims still link without the number being reversible.
 * The rest of the segment (charge amounts, facility-code composites, frequency codes) is clinical /
 * financial and retained.
 *
 * - `CLM-01` (837): Patient Control Number / Claim Submitter's Identifier.
 * - `CLP-01` (835): Patient Control Number (echoed from the claim).
 *
 * @example
 * ```ts
 * import { X12_ACCOUNT_SEGMENTS } from "@cosyte/deid/x12";
 *
 * X12_ACCOUNT_SEGMENTS.has("CLM"); // => true
 * ```
 */
export const X12_ACCOUNT_SEGMENTS: ReadonlySet<string> = new Set<string>(["CLM", "CLP"]);

/**
 * The recognized **clinical / financial / envelope** segments retained: the positive half of the
 * fail-closed rule for X12 (the analogue of the HL7 adapter's `RETAIN_SEGMENTS`). These carry diagnosis
 * / procedure / revenue codes, monetary amounts, quantities, adjustments, and control structure, **no
 * direct patient or relative Safe Harbor identifier**, so their values must survive the over-scrub test
 * byte-identical. A segment that is neither mapped (`NM1` / `N3` / `N4` / `DMG` / `PER` / `REF` / `DTP`
 * / `DTM` / `CLM` / `CLP`) nor on this list **fails closed**: it is removed whole, its identifier
 * included, and every value it carried is recorded, so an unknown segment, or a value that landed where
 * a segment identifier belongs, can never ride a patient identifier through in the clear.
 *
 * Retaining a segment keeps each element only when it has the shape its position expects (a code, a
 * valid date, a number, a bounded administrative reference); a value of any other shape, a free-text
 * component, and an element at a position the shape table does not name are removed and recorded (see
 * `./element-shapes.js`). A date of the individual inside one (`PAT-06` date of death, `INS-12`, an `HI`
 * occurrence or procedure date) is generalized like a `DTP` date. The transaction's creation date
 * (`BHT-04`) and a payment's effective date (`BPR-16`) are kept when they are valid dates: they date the
 * exchange, not the individual.
 *
 * @example
 * ```ts
 * import { X12_RETAIN_SEGMENTS } from "@cosyte/deid/x12";
 *
 * X12_RETAIN_SEGMENTS.has("HI");  // => true  (diagnosis codes, retained)
 * X12_RETAIN_SEGMENTS.has("NM1"); // => false (identity, mapped, not retained)
 * ```
 */
export const X12_RETAIN_SEGMENTS: ReadonlySet<string> = new Set<string>([
  // Envelope / control (ISA/GS/GE/IEA/ST/SE are outside the transaction body walk, but listed for safety)
  "ST",
  "SE",
  "BHT",
  "BGN",
  // Hierarchy spine
  "HL",
  // Claim structure / financial (CLM/CLP are handled by X12_ACCOUNT_SEGMENTS, not retained wholesale)
  "AMT",
  "PAT", // Patient Information (relationship / weight / date-qualifier, dates handled via DTP)
  "CAS", // Claim/Line Adjustment (group + reason codes + amounts)
  "MOA", // Outpatient Adjudication remarks (codes/amounts)
  "MIA", // Inpatient Adjudication remarks
  "QTY", // Quantity
  "LQ", // Industry Code (remark codes)
  "LX", // Transaction Set Line Number
  // (MSG / III / K3 / NTE are NOT retained wholesale, their free-text element is blocked, see
  // X12_FREE_TEXT_ELEMENTS; the coded elements are retained by that handler.)
  // Diagnosis / procedure / clinical codes
  "HI", // Health Care Diagnosis / procedure codes
  "SV1", // Professional Service
  "SV2", // Institutional Service Line
  "SV3", // Dental Service
  "SV5", // Durable Medical Equipment Service
  "SVC", // Service Payment Information (835)
  "SVD", // Service Line Adjudication
  "TOO", // Tooth Identification
  "CR1", // Ambulance Certification
  "CR2", // Chiropractic Certification
  "CR3", // Durable Medical Equipment Certification
  "CRC", // Conditions Indicator
  "HCP", // Health Care Pricing
  "CN1", // Contract Information
  "PS1", // Purchased Service
  "MEA", // Measurements
  "PWK", // Paperwork
  "LIN", // Item Identification (NDC drug code)
  "CTP", // Pricing Information
  "HSD", // Health Care Services Delivery
  "UR", // Peer Review Organization
  // Eligibility / benefit (271)
  "EB", // Eligibility or Benefit Information (coded)
  "EQ", // Eligibility or Benefit Inquiry
  "TRN", // Trace: its trace number (TRN-02) is replaced, the originating company ids decided by shape
  "AAA", // Request Validation
  "INS", // Insured Benefit (relationship / maintenance codes)
  "HD", // Health Coverage (coverage codes)
  "DSB", // Disability Information
  "REL", // Relationship
  // 835 payment order (bank routing / amounts, not the patient)
  "BPR", // Beginning Segment for Payment Order/Remittance
  // NOTE: the 820-premium-specific segments (ENT / RMR / ADX) and the 834 individual-detail segments
  // other than INS / HD (EC / ICM / HLH / LUI / COB / IDC) are deliberately NOT retained: they
  // can carry a subscriber or member identifier, so they are removed whole rather than riding through.
  // 999 / TA1 acknowledgements (structurally PHI-free)
  "AK1",
  "AK2",
  "AK9",
  "IK3",
  "IK4",
  "IK5",
  "CTX",
  // Loop markers (271, 834): a loop identifier code and nothing else
  "LS",
  "LE",
  // Institutional claim codes (837I), claim status (277), services review and decision (278)
  "CL1",
  "STC",
  "UM",
  "HCR",
  // Provider taxonomy, other insurance indicators (837), orthodontic and tooth summary (837D)
  "PRV",
  "OI",
  "DN1",
  "DN2",
]);
