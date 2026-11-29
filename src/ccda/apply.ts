/**
 * The C-CDA **applier**: writes the engine's transformed loci back onto the CDA DOM the extractor
 * walked (a fresh, independent `@xmldom/xmldom` tree parsed from the input document's serialized form,
 * so the caller's parsed model is never mutated). Each coordinate holds a direct handle to its node, so
 * write-back is a direct DOM edit with no path re-resolution; `transformed` and `coords` are
 * index-aligned (both preserve extraction order).
 *
 * Removal is clean: a redacted name / blocked narrative becomes an empty element (`<name/>`,
 * `<text/>`), while a **BYO-redacted** narrative keeps the redactor's prose as the element's
 * text; a redacted telecom loses its `@value`; a generalized date keeps only its year; a
 * pseudonymized id replaces only the id value (the assigning-authority `root` retained); a generalized
 * address keeps only the Safe Harbor 3-digit ZIP (state / country retained) and drops every finer
 * geographic child. Elements the extractor did not touch, the clinical `structuredBody` entries, are
 * left byte-faithful, so structured clinical values survive the over-scrub test unchanged.
 *
 * @packageDocumentation
 */

import { childElements } from "@cosyte/ccda";

import type { TransformedLocus } from "../locus.js";
import { CCDA_KEPT_ADDRESS_PARTS } from "./locus-map.js";
import { isDisplayNameAttribute, isReference, type CcdaCoord } from "./extract.js";
import type { Attr, Element, Node } from "@xmldom/xmldom";

/** DOM `Node.TEXT_NODE`. @internal */
const TEXT_NODE = 3 as const;
/** DOM `Node.ELEMENT_NODE`. */
const ELEMENT_NODE = 1 as const;

/** Remove every child node of an element (elements + text), leaving it empty. */
function removeAllChildren(el: Element): void {
  while (el.firstChild !== null) el.removeChild(el.firstChild);
}

/** Replace an element's content with a single text node. */
function setElementText(el: Element, value: string): void {
  removeAllChildren(el);
  const doc = el.ownerDocument;
  if (doc !== null) el.appendChild(doc.createTextNode(value));
}

/** Remove an element's direct text nodes. */
function removeDirectText(el: Element): void {
  const doomed: Node[] = [];
  const nodes = el.childNodes;
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (n !== null && n !== undefined && n.nodeType === TEXT_NODE) doomed.push(n);
  }
  for (const n of doomed) el.removeChild(n);
}

/**
 * Remove every child node of an `<originalText>` but its `<reference>` into the narrative: its text,
 * CDATA sections, comments, processing instructions and any other child element with all it holds.
 */
function removeOriginalText(el: Element): void {
  const doomed: Node[] = [];
  for (let n = el.firstChild; n !== null; n = n.nextSibling) {
    if (n.nodeType !== ELEMENT_NODE || !isReference(n as Element)) doomed.push(n);
  }
  for (const n of doomed) el.removeChild(n);
}

/** Remove every `displayName` attribute of an element, in any namespace (`@sdtc:displayName`). */
function removeDisplayNames(el: Element): void {
  const doomed: Attr[] = [];
  const attributes = el.attributes;
  for (let i = 0; i < attributes.length; i += 1) {
    const attribute = attributes.item(i);
    if (attribute !== null && isDisplayNameAttribute(attribute)) doomed.push(attribute);
  }
  for (const attribute of doomed) el.removeAttributeNode(attribute);
}

/**
 * Apply a pseudonymized / redacted id: replace the id value it carries, retaining the assigning root.
 * An id with no extension, or an empty one, carries its value in the root, so the root is what changes.
 */
function applyId(el: Element, value: string | null): void {
  const hasExtension = (el.getAttribute("extension") ?? "").length > 0;
  if (value === null) {
    // Redacted (SSN) or blocked: drop the identifying value component.
    if (hasExtension) el.removeAttribute("extension");
    else el.removeAttribute("root");
    return;
  }
  // Pseudonymized surrogate replaces only the value component; the assigning authority (root) stays.
  if (hasExtension) el.setAttribute("extension", value);
  else el.setAttribute("root", value);
}

/** Apply an address edit: keep only the generalized 3-digit ZIP (+ state/country); drop finer geography. */
function applyAddress(el: Element, value: string | null): void {
  for (const child of childElements(el)) {
    const ln = child.localName ?? "";
    if (ln === "postalCode") {
      if (value === null) el.removeChild(child);
      else setElementText(child, value);
    } else if (!CCDA_KEPT_ADDRESS_PARTS.has(ln)) {
      // Street / city / county / precinct / postBox / … dropped. Fail closed: an un-generalizable ZIP
      // (value === null) drops the whole address, so every geographic component is gone.
      el.removeChild(child);
    }
  }
}

/**
 * The `nullFlavor` written where a value was removed: `MSK`, "masked", the HL7 v3 flavor for a value
 * the sender has and withholds for privacy. CDA requires an element to carry a value or a
 * `nullFlavor`, so a removed date of birth or age reads as withheld rather than as malformed. Written
 * on a date of birth and an age; any other removed date is left as it was before this marker existed.
 */
const REMOVED_NULL_FLAVOR = "MSK";

/** `true` for a `<birthTime>` or one of its interval bounds: a date of birth. */
function isBirthTime(el: Element): boolean {
  if (el.localName === "birthTime") return true;
  const parent = el.parentNode as Element | null;
  return parent !== null && parent.localName === "birthTime";
}

/** Remove an element's `@value` and mark it with {@link REMOVED_NULL_FLAVOR}. */
function removeValue(el: Element): void {
  el.removeAttribute("value");
  el.setAttribute("nullFlavor", REMOVED_NULL_FLAVOR);
}

/** Fail closed on an unrecognized element: strip its direct text and value-bearing attrs (keep children). */
function applyBlock(el: Element): void {
  removeDirectText(el);
  el.removeAttribute("value");
  el.removeAttribute("extension");
  el.removeAttribute("root");
}

/**
 * Write the engine's transformed loci back onto the CDA DOM the extractor walked. Mutates the tree in
 * place (it is a fresh parse, never the caller's model). `transformed` and `coords` are index-aligned.
 *
 * @param transformed - The engine's transformed loci, in extraction order.
 * @param coords - The write-back coordinates, index-aligned with `transformed`.
 * @example
 * ```ts
 * import { parseSecureXml, resolveLimits } from "@cosyte/ccda";
 * import { extractCcdaLoci, applyCcda } from "@cosyte/deid/ccda";
 * import { deidentify } from "@cosyte/deid";
 *
 * const dom = parseSecureXml(xml, resolveLimits(undefined), () => {});
 * const { loci, coords } = extractCcdaLoci(dom.documentElement);
 * const { document } = deidentify({ loci }, { context });
 * applyCcda(document.loci, coords);
 * // dom now serializes to spec-clean, transformed C-CDA XML.
 * ```
 */
export function applyCcda(
  transformed: readonly TransformedLocus[],
  coords: readonly CcdaCoord[],
): void {
  for (let i = 0; i < coords.length; i += 1) {
    const coord = coords[i];
    const t = transformed[i];
    if (coord === undefined || t === undefined) continue;
    const { node } = coord;
    switch (coord.edit) {
      case "clear-element":
        // A BYO-redacted narrative (`kind === "freetext"`) with a non-null value → write the
        // redacted prose back in place. Gated on `kind`, so a name locus a custom policy pseudonymized
        // (which shares `clear-element`) still empties rather than writing a surrogate as flat text. A
        // removed name or a blocked narrative (null value) empties the element.
        if (t.kind === "freetext" && t.value !== null) setElementText(node, t.value);
        else removeAllChildren(node);
        break;
      case "clear-telecom":
        node.removeAttribute("value");
        removeAllChildren(node);
        break;
      case "id":
        applyId(node, t.value);
        break;
      case "id-root":
        // A root the header replaced, on an element that carries it beside something else: only the
        // root changes. A withheld value removes it.
        if (t.value === null) node.removeAttribute("root");
        else node.setAttribute("root", t.value);
        break;
      case "date-value":
        if (t.value === null && isBirthTime(node)) removeValue(node);
        else if (t.value === null) node.removeAttribute("value");
        else node.setAttribute("value", t.value);
        break;
      case "age-value":
        // A kept age is the number exactly as it arrived. Anything else goes: an age over 89, one the
        // pass could not read, or a surrogate a custom policy computed, which a `PQ` cannot hold.
        if (t.value === null || t.value !== node.getAttribute("value")) removeValue(node);
        break;
      case "address":
        applyAddress(node, t.value);
        break;
      case "block":
        applyBlock(node);
        break;
      case "block-text":
        // Strip stray direct text on a recognized coded element; its coded attributes are retained.
        removeDirectText(node);
        break;
      case "display-name":
        // Display text beside a code: removed, unless the caller kept it on purpose.
        if (t.disposition !== "retained") removeDisplayNames(node);
        break;
      case "original-text":
        if (t.disposition !== "retained") removeOriginalText(node);
        break;
    }
  }
}
