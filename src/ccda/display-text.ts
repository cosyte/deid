/**
 * The output check for **display text beside a code** in C-CDA: no `displayName` attribute in any
 * namespace and no `<originalText>` holding text, directly or in a child element, may be left in what
 * a run returns, unless the caller set `keepDisplayText`. It reads the edited tree, at any depth,
 * header and body alike.
 *
 * @packageDocumentation
 * @internal
 */

import { childElements } from "@cosyte/ccda";

import { DeidError, FATAL_CODES } from "../codes.js";
import { holdsOriginalText, isDisplayNameAttribute } from "./extract.js";
import type { Element } from "@xmldom/xmldom";

/** Whether an element, or any element below it, holds display text. */
function holdsDisplayText(el: Element): boolean {
  const attributes = el.attributes;
  for (let i = 0; i < attributes.length; i += 1) {
    const attribute = attributes.item(i);
    if (attribute !== null && isDisplayNameAttribute(attribute)) return true;
  }
  if (el.localName === "originalText" && holdsOriginalText(el)) return true;
  return childElements(el).some(holdsDisplayText);
}

/**
 * Refuse an edited document that still holds a `@displayName` or the text of an `<originalText>`.
 *
 * @param root - The `ClinicalDocument` element after the applier wrote it.
 * @throws {@link DeidError} `DEID_OUTPUT_INVALID`, naming no value, when one is found.
 * @internal
 */
export function assertNoCcdaDisplayText(root: Element): void {
  if (!holdsDisplayText(root)) return;
  throw new DeidError(
    FATAL_CODES.DEID_OUTPUT_INVALID,
    "a displayName or originalText was found in this run's C-CDA output after the pass removed " +
      "every one it reached; no de-identified document is returned for output that still holds " +
      "that free text",
  );
}
