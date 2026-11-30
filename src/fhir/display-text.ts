/**
 * The output check for **display text beside a code** in FHIR: no `Coding.display` and no
 * `CodeableConcept.text` may be left in what a run returns, unless the caller set `keepDisplayText`.
 *
 * The extractor finds each one by its R4 type and the applier removes it, so this check reads the
 * rebuilt tree the same way, at any depth: contained resources, Bundle entries and extensions
 * included. The one coding it passes over is the run's own transform label in `meta.security`
 * ({@link FHIR_TRANSFORMED_SECURITY_LABEL}), whose `display` is the published v3 term.
 *
 * @packageDocumentation
 * @internal
 */

import {
  getProperty,
  isComplex,
  isList,
  isPrimitive,
  resourceType,
  type FhirComplex,
  type FhirNode,
} from "@cosyte/fhir";

import { DeidError, FATAL_CODES } from "../codes.js";
import { ANY_RESOURCE, fhirElementsOf, fhirResourceStructure } from "./element-names.js";
import { isDisplayTextElement, primitiveString } from "./extract.js";
import { FHIR_TRANSFORMED_SECURITY_LABEL } from "./transform-labels.js";

/** The structure an extension is read as: R4 lists `extension` with no type of its own. */
const EXTENSION = "Extension";

/** The one element whose codings may hold the run's own transform label. */
const SECURITY_LABELS = "Meta.security";

/** `true` when a primitive at this property holds a value or carries anything beside one. */
function holdsText(node: FhirNode): boolean {
  if (!isPrimitive(node)) return true;
  return primitiveString(node).length > 0 || node.extension !== undefined || node.id !== undefined;
}

/** `true` for the run's own transform label coding: the published v3 term, written by the applier. */
function isOwnSecurityLabel(coding: FhirComplex): boolean {
  const read = (name: string): string | undefined => {
    const value = getProperty(coding, name);
    return value !== undefined && isPrimitive(value) ? primitiveString(value) : undefined;
  };
  return (
    coding.properties.length === 3 &&
    read("system") === FHIR_TRANSFORMED_SECURITY_LABEL.system &&
    read("code") === FHIR_TRANSFORMED_SECURITY_LABEL.code &&
    read("display") === FHIR_TRANSFORMED_SECURITY_LABEL.display
  );
}

/**
 * Whether a structure, read as `structure`, holds display text at any depth. `labels` is set for the
 * codings of `Meta.security`, where the run's own transform label is passed over.
 */
function holdsDisplayText(node: FhirNode, structure: string | null, labels: boolean): boolean {
  if (isList(node)) return node.items.some((item) => holdsDisplayText(item, structure, labels));
  if (!isComplex(node)) return false;
  // A structure R4 does not define (a resource of an unknown type, a complex where R4 puts a
  // primitive) has no element R4 names, and its extensions are still read.
  const own =
    structure === ANY_RESOURCE ? (fhirResourceStructure(resourceType(node)) ?? null) : structure;
  if (labels && isOwnSecurityLabel(node)) return false;
  const elements = fhirElementsOf(own);
  return node.properties.some((prop) => {
    if (isDisplayTextElement(own, prop.name)) return holdsText(prop.value);
    const isExtension = prop.name === "extension" || prop.name === "modifierExtension";
    const type = isExtension ? EXTENSION : (elements.get(prop.name) ?? null);
    return holdsDisplayText(prop.value, type, `${own}.${prop.name}` === SECURITY_LABELS);
  });
}

/**
 * Refuse a rebuilt resource that still holds a `Coding.display` or a `CodeableConcept.text`.
 *
 * @param resource - The resource the run returns.
 * @throws {@link DeidError} `DEID_OUTPUT_INVALID`, naming no value, when one is found.
 * @internal
 */
export function assertNoFhirDisplayText(resource: FhirComplex): void {
  // Stryker disable next-line BooleanLiteral: the root is a resource, which is never a three-part coding, so the label test cannot pass it over either way
  if (!holdsDisplayText(resource, ANY_RESOURCE, false)) return;
  throw new DeidError(
    FATAL_CODES.DEID_OUTPUT_INVALID,
    "a Coding.display or CodeableConcept.text was found in this run's output after the pass " +
      "removed every one it reached; no de-identified resource is returned for output that still " +
      "holds that free text",
  );
}
