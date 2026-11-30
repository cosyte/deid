/**
 * The few things a test reads differently on the two release lines the HL7 v2, FHIR and C-CDA peer
 * ranges admit. The lowest-peers job runs this suite on 0.1, every other job on 0.2, so a test that
 * names a parser's code, a repetition in a dot-path, or the shape `parseResource` returns goes
 * through one of these and holds on both.
 */

import { VERSION as CCDA_VERSION } from "@cosyte/ccda";
import { parseResource, VERSION as FHIR_VERSION, type FhirComplex } from "@cosyte/fhir";
import { VERSION as HL7_VERSION } from "@cosyte/hl7";
import * as x12Arbitraries from "@cosyte/x12/arbitraries";

const onFirstLine = (version: string): boolean => version.startsWith("0.1.");

/**
 * An `@cosyte/hl7` code as the installed release spells it: 0.2 puts `HL7_` in front of every code.
 *
 * @param name - The code's 0.1 spelling (`"NO_MSH_SEGMENT"`).
 * @returns The spelling the installed release emits.
 */
export const hl7Code = (name: string): string => (onFirstLine(HL7_VERSION) ? name : `HL7_${name}`);

/**
 * An `@cosyte/fhir` code as the installed release spells it: 0.2 puts `FHIR_` in front of every code.
 *
 * @param name - The code's 0.1 spelling (`"MALFORMED_JSON"`).
 * @returns The spelling the installed release emits.
 */
export const fhirCode = (name: string): string =>
  onFirstLine(FHIR_VERSION) ? name : `FHIR_${name}`;

/**
 * An `@cosyte/ccda` code as the installed release spells it: 0.2 puts `CCDA_` in front of every code.
 *
 * @param name - The code's 0.1 spelling (`"NOT_WELL_FORMED_XML"`).
 * @returns The spelling the installed release emits.
 */
export const ccdaCode = (name: string): string =>
  onFirstLine(CCDA_VERSION) ? name : `CCDA_${name}`;

/** Whether the installed `@cosyte/ccda` is on its 0.1 line. */
export const ccdaFirstLine = onFirstLine(CCDA_VERSION);

/**
 * The bracket an `@cosyte/hl7` dot-path writes for the field repetition at `ordinal`, counted from 0
 * (the first repetition is 0). 0.1 numbers a dot-path repetition from 0 and 0.2 from 1, and 0.2 reads
 * `[1]` as the first repetition, so a literal bracket would name another repetition on one line.
 *
 * @param ordinal - The repetition, counted from 0.
 * @returns The bracketed index for the installed release (`"[0]"` on 0.1, `"[1]"` on 0.2).
 */
export const rep = (ordinal: number): string =>
  `[${String(onFirstLine(HL7_VERSION) ? ordinal : ordinal + 1)}]`;

/**
 * The resource `parseResource` reads from `json`, on either line: 0.1 returns it as `resource` on a
 * result object, and 0.2 returns the resource itself.
 *
 * @param json - FHIR JSON text.
 * @returns The parsed resource.
 */
export function readFhir(json: string): FhirComplex {
  const parsed: FhirComplex | { readonly resource: FhirComplex } = parseResource(json);
  return "kind" in parsed ? parsed : parsed.resource;
}

/**
 * The codes of what `parseResource` tolerated reading `json`, on either line: 0.1 lists them as
 * `issues` on its result, and 0.2 as `warnings` on the resource.
 *
 * @param json - FHIR JSON text.
 * @returns Each code, in the order the read met them.
 */
export function fhirReadCodes(json: string): readonly string[] {
  const parsed: {
    readonly warnings?: readonly { readonly code: string }[];
    readonly issues?: readonly { readonly code: string }[];
  } = parseResource(json);
  return (parsed.warnings ?? parsed.issues ?? []).map((w) => w.code);
}

/** The `@cosyte/x12/arbitraries` exports, read by name. */
const X12_ARBITRARIES: Readonly<Record<string, unknown>> = x12Arbitraries;

/**
 * The generator of a spec `buildInterchange` builds, on either line: 0.2 names it
 * `interchangeInput`, and 0.1, which the lowest end of the peer range installs, names it only by
 * its former name, which 0.2 deprecates.
 */
export const interchangeInput = (X12_ARBITRARIES["interchangeInput"] ??
  X12_ARBITRARIES["interchangeSpec"]) as typeof x12Arbitraries.interchangeInput;
