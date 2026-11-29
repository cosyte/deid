/**
 * The one extension the FHIR adapter keeps whole: the R4 `data-absent-reason` extension, which
 * stands in for a value R4 requires and the sender does not have (a `MessageHeader.source.endpoint`
 * for a source system with no address). R4 gives it one value, a `valueCode` bound, required, to the
 * DataAbsentReason value set, which is the whole of a closed code system of fifteen codes. A code
 * from that set names why a value is missing and nothing about the patient, so an extension that is
 * exactly the `url` and such a code carries no text the sender chose. Every other extension, and
 * this one in any other shape, is decided by the fail-closed rule.
 *
 * Sources: the R4 (4.0.1) definitions `extension-data-absent-reason.json` (context `Element`, a
 * `valueCode` only, binding strength `required`), `valueset-data-absent-reason.json` (the whole code
 * system) and `codesystem-data-absent-reason.json` (the fifteen codes below), all published at
 * `https://hl7.org/fhir/R4/`.
 *
 * @packageDocumentation
 */

import { isComplex, isPrimitive, type FhirComplex, type FhirNode } from "@cosyte/fhir";

/** The canonical url of the R4 `data-absent-reason` extension, matched exactly. */
const DATA_ABSENT_REASON_URL = "http://hl7.org/fhir/StructureDefinition/data-absent-reason";

/** Every code of the R4 (4.0.1) DataAbsentReason code system, the value set R4 binds the value to. */
const DATA_ABSENT_REASON_CODES: ReadonlySet<unknown> = new Set([
  "unknown",
  "asked-unknown",
  "temp-unknown",
  "not-asked",
  "asked-declined",
  "masked",
  "not-applicable",
  "unsupported",
  "as-text",
  "error",
  "not-a-number",
  "negative-infinity",
  "positive-infinity",
  "not-performed",
  "not-permitted",
]);

/**
 * The value a property holds when it is a primitive with a value and nothing else: no element id, no
 * extension and no `_`-sibling text. `undefined` for any other shape. The caller compares it with
 * strings, so a number or a boolean matches nothing.
 */
function bareValue(node: FhirNode | undefined): unknown {
  if (node === undefined || !isPrimitive(node)) return undefined;
  if (Object.keys(node).some((key) => key !== "kind" && key !== "value")) return undefined;
  return node.value;
}

/**
 * `true` when the node is a `data-absent-reason` extension the pass keeps whole: a structure with
 * exactly two properties, a `url` that is the R4 url and a `valueCode` that is one of the R4 codes,
 * each a bare value. An element id, a second value, a nested extension, any other key, metadata on
 * either string, a look-alike url and a code outside the set all make it an ordinary extension.
 *
 * @internal
 */
export function isDataAbsentReason(node: FhirNode): node is FhirComplex {
  if (!isComplex(node) || node.properties.length !== 2) return false;
  const url = node.properties.find((p) => p.name === "url");
  const code = node.properties.find((p) => p.name === "valueCode");
  return (
    bareValue(url?.value) === DATA_ABSENT_REASON_URL &&
    DATA_ABSENT_REASON_CODES.has(bareValue(code?.value))
  );
}
