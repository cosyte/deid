/**
 * The C-CDA **extractor**: walks a parsed CDA DOM (the hardened `@xmldom/xmldom` tree the sibling
 * `@cosyte/ccda` parser produces via `parseSecureXml`) and produces the format-agnostic
 * {@link GenericLocus} list the core engine transforms, plus a **parallel coordinate list** ({@link
 * CcdaCoord}) holding a direct handle to the DOM node each locus came from, so the applier writes each
 * transformed value back with no path re-parsing. Loci and coordinates are produced in the same order,
 * so `result.document.loci[i]` corresponds to `coords[i]`.
 *
 * PHI is located **structurally**, per the cited {@link CCDA_LOCUS_MAP}: the person `<name>` /
 * `<telecom>` / `<addr>` / `<birthTime>` / person-role `<id>` and participation dates of the CDA
 * **header participations** (recordTarget/patient + guardian, author, informant, authenticator,
 * legalAuthenticator, dataEnterer, participant, custodian, documentationOf, componentOf, relatives
 * included). The **fail-closed** rule governs everything else: section narrative `<text>`
 * blocks and the unstructured `nonXMLBody` are blocked; an element carrying a value that is neither a
 * mapped PHI element nor a recognized coded/administrative one is blocked; the clinical
 * **structuredBody** entries are retained untouched (the over-scrub guard): a `<name>` there is a drug
 * or material name, not a person, so it must survive.
 *
 * @packageDocumentation
 */

import { attr, childElements, children, text, xsiType } from "@cosyte/ccda";

import { isAgeCode, type ObservationCodeSystem } from "../age-codes.js";
import { SAFE_HARBOR_CATEGORIES, type SafeHarborCategory } from "../categories.js";
import { WITHHELD_LOCUS_TOKEN, isWithheldToken, safeLocusToken } from "../derived-token.js";
import { DISPLAY_TEXT_LOCUS, type GenericLocus } from "../locus.js";
import {
  enumerateOrFail,
  UnexaminedResidualBuilder,
  type UnexaminedResidual,
} from "../residual.js";
import {
  CCDA_ENVELOPE_ELEMENTS,
  CCDA_KEPT_ADDRESS_PARTS,
  CCDA_LOCUS_MAP,
  V3_NS,
  categoryForIdRoot,
  isRetainedCcdaElement,
} from "./locus-map.js";
import type { Attr, CharacterData, Element, Node } from "@xmldom/xmldom";

/** DOM `Node.ELEMENT_NODE`: a child the walk descends into rather than reading as character data. */
const ELEMENT_NODE = 1 as const;
/** DOM `Node.TEXT_NODE`. @internal */
const TEXT_NODE = 3 as const;
/** DOM `Node.CDATA_SECTION_NODE`: character data an XML parser keeps as its own node kind. */
const CDATA_SECTION_NODE = 4 as const;
/** DOM `Node.PROCESSING_INSTRUCTION_NODE`. */
const PROCESSING_INSTRUCTION_NODE = 7 as const;
/** DOM `Node.COMMENT_NODE`. */
const COMMENT_NODE = 8 as const;
/** `xsi:type` prefixes that denote a periodic/dosing interval, NOT a calendar date, never generalized. */
const PERIOD_TYPES: readonly string[] = ["PIVL", "EIVL", "SXPR", "PPD"];
/**
 * The XML Schema instance namespace `xsi:type` lives in. Read by namespace rather than by the `xsi:`
 * prefix, because a document is free to bind that namespace to any prefix it likes and the date rule
 * resolves it the same way.
 */
const XSI_NS = "http://www.w3.org/2001/XMLSchema-instance";

/** How the applier writes one transformed locus back onto the CDA DOM node it came from. */
export type CcdaEditKind =
  | "clear-element"
  | "clear-telecom"
  | "id"
  | "id-root"
  | "date-value"
  | "age-value"
  | "address"
  | "block"
  | "block-text"
  | "display-name"
  | "original-text";

/**
 * A write-back coordinate: a direct handle to the DOM node one extracted locus came from, plus how to
 * write the transformed value back onto it. Carries no value.
 */
export interface CcdaCoord {
  /** The DOM element to edit. */
  readonly node: Element;
  /** How to write the transformed value back. */
  readonly edit: CcdaEditKind;
}

/** The paired output of {@link extractCcdaLoci}: loci for the engine + coordinates for the applier. */
export interface CcdaExtraction {
  /** The located candidate values, in document order. */
  readonly loci: GenericLocus[];
  /** The write-back coordinates, index-aligned with {@link loci}. */
  readonly coords: CcdaCoord[];
  /**
   * Every **value-bearing position the pass hands through that no locus rule named**: an attribute or a
   * run of direct text on an element inside the retained clinical body, the document envelope, or a
   * wrapper the header sweep passed over. The unit is the position, so an attribute no rule reached is
   * listed even where the pass acted on a *different* attribute of the same element. Counted and
   * located, never transformed.
   */
  readonly unexaminedResiduals: readonly UnexaminedResidual[];
}

/**
 * The positions of one element a locus rule **reached and decided about**, whatever it then decided: a
 * `nullFlavor`-only `<id>`, a dosing-interval `<effectiveTime>` and a recognized coded element whose
 * coded attributes the over-scrub guard keeps are all decisions, not silences.
 *
 * The unit is the **position**, never the element. A rule that reaches one attribute of an element says
 * nothing about the element's other attributes: `actTelecom` clears a `<telecom>`'s `@value` and its
 * `@use` is handed through untouched, so `@use` is a position nothing examined and is measured as one.
 */
interface NamedPositions {
  /**
   * The attribute **nodes** a rule read or wrote. Node identity rather than name, because an attribute
   * is addressed two ways here: by name (`@value`) and by namespace (`xsi:type`, whose prefix a document
   * chooses), and only the node is the same thing under both.
   */
  readonly attributes: Set<Attr>;
  /** `true` when a rule reached the element's own run of direct character text. */
  text: boolean;
  /**
   * `true` when an edit removes every non-element child node of the element (an `<originalText>`
   * whose display text is removed: its text, CDATA sections, comments and processing instructions),
   * so none of them is handed through.
   */
  characterData: boolean;
  /**
   * `true` when a decision consumed everything **below** the element. Deliberately says nothing about
   * the element's own positions: `clear-element` empties an element's children and leaves every one of
   * its attributes in place, so those attributes are still handed through.
   */
  subtree: boolean;
}

/** The mutable pair the sweep accumulates into, before it is frozen into a {@link CcdaExtraction}. */
interface CcdaLocusAccumulator {
  readonly loci: GenericLocus[];
  readonly coords: CcdaCoord[];
  /** What each rule named, recorded at the decision site, keyed by the element the decision was about. */
  readonly named: Map<Element, NamedPositions>;
  /**
   * Every `<id>` root the pass replaced because the `<id>` had no extension (the root alone is the
   * identifier), with the category it was replaced under. The body reads it, so an `<id>` there that
   * carries the same root gets the same replacement and the link between the two still holds.
   */
  readonly replacedRoots: Map<string, SafeHarborCategory>;
  /**
   * Every element whose `@root` a coordinate already writes: an extension-less `<id>` replaced, or an
   * element blocked (which removes its root). The closing pass that replaces a replaced root wherever
   * else it sits ({@link replaceRootsEverywhere}) leaves these alone.
   */
  readonly rootWritten: Set<Element>;
  /** The path segments of each parent's element children, composed once per extraction. */
  readonly segments: SegmentCache;
}

/** One element child of a parent and the path segment it prints. */
interface ChildSegment {
  readonly el: Element;
  readonly path: string;
}

/** The segments of each parent's element children, kept for the length of one extraction. */
type SegmentCache = Map<Element, readonly ChildSegment[]>;

/**
 * Which of the applier's edits removes **every child node** of the element it is written onto, and
 * therefore leaves nothing below it for the enumeration to have missed.
 *
 * This is the one fact the enumeration's early return rests on, so it is derived from the edit kind at
 * the single place a coordinate is created ({@link push}) rather than asserted by hand at each rule. A
 * `Record` keyed by {@link CcdaEditKind} makes it **exhaustive**: a new edit cannot be added without
 * deciding, here, whether the enumeration may stop descending under it.
 *
 * Only the two `clear-*` edits qualify, because only they call the applier's `removeAllChildren`. The
 * others each hand something below the element through: `address` **keeps** the state / country children
 * ({@link CCDA_KEPT_ADDRESS_PARTS}) verbatim, `block` and `block-text` remove the element's own text
 * nodes and leave every child element where it was, `original-text` removes an `<originalText>`'s
 * text and character data and leaves its `<reference>`, and `id` / `id-root` / `date-value` /
 * `age-value` / `display-name` rewrite one attribute.
 */
const EDIT_REMOVES_EVERY_CHILD_NODE: Readonly<Record<CcdaEditKind, boolean>> = {
  "clear-element": true,
  "clear-telecom": true,
  address: false,
  block: false,
  "block-text": false,
  id: false,
  "id-root": false,
  "date-value": false,
  "age-value": false,
  "display-name": false,
  "original-text": false,
};

/** Append a locus + its coordinate to the accumulator, recording what its edit reaches below the node. */
function push(out: CcdaLocusAccumulator, locus: GenericLocus, coord: CcdaCoord): void {
  out.loci.push(locus);
  out.coords.push(coord);
  if (EDIT_REMOVES_EVERY_CHILD_NODE[coord.edit]) named(out, coord.node).subtree = true;
  if (writesRoot(coord)) out.rootWritten.add(coord.node);
}

/**
 * `true` when the applier writes this coordinate's element's `@root`: an `id-root` edit, a `block`
 * (which removes it), and an `id` edit on an `<id>` with no extension, whose root is its value.
 */
function writesRoot(coord: CcdaCoord): boolean {
  if (coord.edit === "id-root" || coord.edit === "block") return true;
  return coord.edit === "id" && isExtensionless(coord.node);
}

/** The named-position record for an element, created empty on first use. */
function named(out: CcdaLocusAccumulator, el: Element): NamedPositions {
  const existing = out.named.get(el);
  if (existing !== undefined) return existing;
  const fresh: NamedPositions = {
    attributes: new Set<Attr>(),
    text: false,
    characterData: false,
    subtree: false,
  };
  out.named.set(el, fresh);
  return fresh;
}

/** Record that a rule named these attributes of this element, whatever it then decided about them. */
function nameAttributes(out: CcdaLocusAccumulator, el: Element, names: readonly string[]): void {
  const record = named(out, el);
  for (const name of names) {
    const node = el.getAttributeNode(name);
    if (node !== null) record.attributes.add(node);
  }
}

/** Record that a rule named an attribute resolved by namespace, whatever prefix the document bound it to. */
function nameAttributeNS(
  out: CcdaLocusAccumulator,
  el: Element,
  namespace: string,
  localName: string,
): void {
  const node = el.getAttributeNodeNS(namespace, localName);
  if (node !== null) named(out, el).attributes.add(node);
}

/**
 * Record that a rule named **every one** of this element's own positions: all of its attributes and its
 * direct text. Reserved for the over-scrub guard, whose decision is explicitly about the whole coded
 * element ("its coded attributes are retained"), never for a rule that reaches a named attribute.
 */
function nameOwnPositions(out: CcdaLocusAccumulator, el: Element): void {
  const record = named(out, el);
  const attributes = el.attributes;
  for (let i = 0; i < attributes.length; i += 1) {
    const attribute = attributes.item(i);
    if (attribute !== null) record.attributes.add(attribute);
  }
  record.text = true;
}

/** Record that a rule reached the element's own run of direct character text. */
function nameText(out: CcdaLocusAccumulator, el: Element): void {
  named(out, el).text = true;
}

/**
 * Record that the applier removes **every child node** of this element, so nothing below it is handed
 * through. Set from the edit kind in {@link push}, never asserted by a rule: "the rule decided about
 * this subtree" and "the applier deletes this subtree" are different claims, and only the second one
 * lets the enumeration stop descending.
 *
 * Called directly for an element **no coordinate names** whose content the applier nonetheless removes
 * as part of an edit written onto its parent (an `<addr>`'s finer geographic children).
 */
function nameSubtree(out: CcdaLocusAccumulator, el: Element): void {
  named(out, el).subtree = true;
}

/** Record that an element is removed outright: its own positions and everything below it are gone. */
function nameWholeElement(out: CcdaLocusAccumulator, el: Element): void {
  nameOwnPositions(out, el);
  nameSubtree(out, el);
}

/**
 * The concatenated **direct** (non-descendant) text of an element, trimmed. `""` when there is none.
 *
 * **Text nodes only, deliberately, and it is the applier's reach that fixes that.** The applier's
 * `removeDirectText` deletes text nodes and nothing else, so a CDATA section on a blocked element rides
 * through untouched; summing one here would put a value in a `block` locus that the applier then fails
 * to remove, which is a false audit entry rather than a fix. Character data the rules do not reach is
 * **measured** instead, by {@link recordOwnCharacterData} - what this phase is for.
 */
function directText(el: Element): string {
  let acc = "";
  const nodes = el.childNodes;
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (n !== null && n !== undefined && n.nodeType === TEXT_NODE) acc += n.nodeValue ?? "";
  }
  return acc.trim();
}

/** `true` when an attribute is present and non-empty. */
function hasAttr(el: Element, name: string): boolean {
  const v = attr(el, name);
  return v !== undefined && v.length > 0;
}

/**
 * Build the value-free path segment for every element child of `parent`: **the one place a CDA path
 * segment is composed**, used by both the header sweep and the body narrative descent.
 *
 * The element's local name is **bounded before it becomes a path segment** ({@link safeLocusToken}):
 * an XML name is unbounded by the XML specification, so an element name is only an identifier by
 * convention.
 *
 * ## The index base, which a manifest reader must be able to state without this file
 *
 * `[n]` is the child's index **among its document siblings that print the same segment name**, and it
 * is emitted in exactly two cases:
 *
 * - **more than one sibling prints that name**, so the name alone would not say which one this is; or
 * - **the name was refused**, because `<withheld>` names nothing, so the index is the only "where"
 *   that position has left. A refused segment therefore always carries one, even when it is the only
 *   refusal at that level.
 *
 * Three consequences worth stating, because each has been mis-read:
 *
 * - **It counts document siblings, not manifest rows, so the indices in a manifest can be gapped.** A
 *   sibling that yields no locus (an empty `<text>`, an `<entry>` whose narrative is a `<reference>`
 *   into the section, a `nullFlavor`-only `<id>`) contributes no row, and the surviving rows keep
 *   their document indices. `component[2]` alone means two siblings had nothing to record, not that
 *   rows went missing. Do not document it as a counter derivable from the manifest alone.
 * - The counter keys on the **printed** name, not on `namespaceURI|name`. A path prints no namespace,
 *   so keying on one hid the counter from the reader and let two refused siblings in *different*
 *   namespaces both print a bare `<withheld>` and aggregate into a single manifest row.
 * - Only the printed path is affected. Every scrub decision below dispatches on the **raw**
 *   `localName` and namespace, so a refusal degrades an audit label and never moves what is
 *   de-identified.
 *
 * Segments composed here are element names. The fixed-string segments (`structuredBody`,
 * `nonXMLBody/text`, and an interval's `low` / `high` / `center` bounds) do not pass through this
 * function and carry no index; the CDA schema allows each at most once at its position.
 *
 * One pass walks the tree up to three times (the sweeps, the closing root pass and the enumeration),
 * so the segments of each parent are composed on its first visit and kept in `cache` for the others.
 * The cache lives for one extraction only: the applier edits the tree after it, so segments kept
 * across extractions could name children that are gone.
 */
function childSegments(cache: SegmentCache, parent: Element): readonly ChildSegment[] {
  const cached = cache.get(parent);
  // Stryker disable next-line ConditionalExpression: with the test always false, every visit composes the segments again and prints the same ones, so the mutant changes what is allocated and nothing a test can read
  if (cached !== undefined) return cached;
  const segments = segmentsOf(parent);
  // Stryker disable next-line CallExpression: without the call, the next visit composes the segments again and prints the same ones, so the mutant changes what is allocated and nothing a test can read
  cache.set(parent, segments);
  return segments;
}

/**
 * The segments of a parent's element children, composed afresh: the work {@link childSegments} does
 * once per parent and keeps.
 *
 * Most elements have no element child or one, and a lone child shares its name with no sibling, so it
 * is indexed only when its name was refused. The two maps that count siblings are built only where
 * there are two or more: building them for every element was most of what a walk allocated.
 */
function segmentsOf(parent: Element): ChildSegment[] {
  const elements = childElements(parent);
  // Stryker disable next-line ConditionalExpression: with the test always false, a lone child takes the counting path and prints the same segment, so the mutant changes what is allocated and nothing a test can read
  return elements.length < 2 ? loneSegments(elements) : countedSegments(elements);
}

/** The segment of each of fewer than two children: no sibling shares its name. */
function loneSegments(elements: readonly Element[]): ChildSegment[] {
  return elements.map((el) => ({ el, path: segment(nameOf(el), 0, false) }));
}

/** The segments of two or more children, each indexed among the siblings that print its name. */
function countedSegments(elements: readonly Element[]): ChildSegment[] {
  const counts = new Map<string, number>();
  for (const el of elements) {
    const name = nameOf(el);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return elements.map((el) => {
    const name = nameOf(el);
    const idx = seen.get(name) ?? 0;
    seen.set(name, idx + 1);
    /* v8 ignore next -- `counts` was filled from these same names just above, so `?? 1` never runs */
    return { el, path: segment(name, idx, (counts.get(name) ?? 1) > 1) };
  });
}

/**
 * An element's local name, bounded before it becomes a path segment ({@link safeLocusToken}). An
 * element with no local name has nothing to print and reads withheld, as a refused name does.
 */
function nameOf(el: Element): string {
  return safeLocusToken(el.localName ?? WITHHELD_LOCUS_TOKEN, "xmlName");
}

/**
 * One child's path segment: its bounded name, with its index among the siblings that print the same
 * name when it has such a sibling (`shared`) or when the name was refused ({@link childSegments}).
 */
function segment(name: string, idx: number, shared: boolean): string {
  return shared || isWithheldToken(name) ? `${name}[${String(idx)}]` : name;
}

/** Join a running path with a child segment. */
function join(base: string, seg: string): string {
  return base === "" ? seg : `${base}/${seg}`;
}

/** Extract a person `<name>` locus: redacted (whole element cleared). */
function actName(out: CcdaLocusAccumulator, el: Element, path: string): void {
  // The rule reads the element's whole text and the applier empties it: its text and everything below it
  // are decided (the subtree half comes from the edit kind, in `push`). Its attributes are not -
  // `clear-element` leaves every one of them in place.
  nameText(out, el);
  push(
    out,
    { path, kind: "identifier", category: SAFE_HARBOR_CATEGORIES.NAMES, value: text(el) ?? "" },
    { node: el, edit: "clear-element" },
  );
}

/** Extract a `<telecom>` locus: redacted (its `@value` cleared). */
function actTelecom(out: CcdaLocusAccumulator, el: Element, path: string): void {
  // The rule's subject is the `@value` that carries the number, plus the children the applier removes
  // with it. A `<telecom use="HP">`'s `@use` is not in that set and is handed through untouched.
  nameAttributes(out, el, ["value"]);
  nameText(out, el);
  push(
    out,
    {
      path,
      kind: "identifier",
      category: SAFE_HARBOR_CATEGORIES.PHONE,
      value: attr(el, "value") ?? "",
    },
    { node: el, edit: "clear-telecom" },
  );
}

/**
 * Extract an `<addr>` locus: generalized to the safe 3-digit ZIP; finer geography dropped by apply.
 *
 * **The decision is per geographic CHILD, and only part of the `<addr>` goes away**, so the coverage is
 * recorded child by child rather than as one blanket "the subtree is decided". The applier drops every
 * finer component outright, replaces the `<postalCode>`'s content with the generalized prefix, and keeps
 * the state / country children **verbatim** - so what rides through inside a kept child (its own
 * attributes, its descendants, a comment) is a position no rule reached, and the enumeration descends to
 * count it. The `<addr>`'s own attributes and its own character data are decided by nothing either.
 */
function actAddr(out: CcdaLocusAccumulator, el: Element, path: string): void {
  for (const child of childElements(el)) {
    const ln = child.localName ?? "";
    if (ln === "postalCode") {
      // `setElementText` replaces the element's content and leaves its attributes in place.
      nameText(out, child);
      nameSubtree(out, child);
    } else if (CCDA_KEPT_ADDRESS_PARTS.has(ln)) {
      // Retained as Safe Harbor permits: a decision about this element's VALUE, and about nothing else
      // on it. Its attributes and everything below it are handed through and are enumerated.
      nameText(out, child);
    } else {
      nameWholeElement(out, child); // removed outright: nothing here reaches the output
    }
  }
  const postal = children(el, "postalCode")[0];
  const zip = postal === undefined ? "" : (text(postal) ?? "");
  push(
    out,
    { path, kind: "zip", category: SAFE_HARBOR_CATEGORIES.GEOGRAPHIC, value: zip },
    { node: el, edit: "address" },
  );
}

/** `true` when an `<id>` carries no extension, or an empty one: its root alone is the identifier. */
function isExtensionless(el: Element): boolean {
  return (attr(el, "extension") ?? "").length === 0;
}

/**
 * Replace the root of an extension-less `<id>`: in CDA's `II` datatype a root with no extension is
 * itself the unique identifier. It is marked as a referenced identifier, so the engine writes a
 * replacement rather than removing it (an `<id>` with neither part would no longer say what it
 * identifies), and the same root gets the same replacement throughout the document, so two places
 * that name the same thing still name the same thing. The first category a root is replaced under is
 * the one every later occurrence of it takes, so a keyed policy writes one surrogate for it too.
 */
function replaceRoot(
  out: CcdaLocusAccumulator,
  el: Element,
  path: string,
  root: string,
  category: SafeHarborCategory,
): void {
  const settled = out.replacedRoots.get(root) ?? category;
  out.replacedRoots.set(root, settled);
  push(
    out,
    { path, kind: "identifier", category: settled, referencedId: true, value: root },
    { node: el, edit: "id" },
  );
}

/**
 * Replace a root the header replaced **wherever else it sits**: on an `<id>` that carries an
 * extension, in the header or the body, and on any other element that carries it as its `@root`. A
 * root the header replaced was an identifier on its own, so it must not survive beside an extension
 * either: the extension is decided as it always was (transformed in the header, kept and counted in
 * the body), and the root takes the same replacement it took in the header, at its own position
 * (`.../id@root`). An element whose root a coordinate already writes is left to it, and nothing below
 * an element the applier empties is visited, because nothing below it reaches the output. Paths are composed exactly as the sweeps compose them
 * ({@link childSegments}).
 */
function replaceRootsEverywhere(out: CcdaLocusAccumulator, parent: Element, path: string): void {
  if (out.replacedRoots.size === 0) return;
  for (const { el, path: seg } of childSegments(out.segments, parent)) {
    const childPath = join(path, seg);
    const root = attr(el, "root");
    const category = root === undefined ? undefined : out.replacedRoots.get(root);
    if (root !== undefined && category !== undefined && !out.rootWritten.has(el)) {
      nameAttributes(out, el, ["root"]);
      push(
        out,
        {
          path: `${childPath}@root`,
          kind: "identifier",
          category,
          referencedId: true,
          value: root,
        },
        { node: el, edit: "id-root" },
      );
    }
    if (out.named.get(el)?.subtree !== true) replaceRootsEverywhere(out, el, childPath);
  }
}

/**
 * Extract a person-role `<id>` locus. With an extension, the extension is the identifier and is
 * transformed (an SSN-rooted id is redacted), and the root, the assigning authority, is kept. With no
 * extension, or an empty one, the root is the identifier and is replaced ({@link replaceRoot}).
 */
function actId(out: CcdaLocusAccumulator, el: Element, path: string): void {
  // The id rule reads the assigning authority and the id value, and the applier rewrites one of them.
  nameAttributes(out, el, ["root", "extension"]);
  const root = attr(el, "root");
  const extension = attr(el, "extension");
  if (extension === undefined || extension.length === 0) {
    if (root === undefined || root.length === 0) return; // nullFlavor-only id, nothing to transform
    replaceRoot(out, el, path, root, categoryForIdRoot(root));
    return;
  }
  push(
    out,
    { path, kind: "identifier", category: categoryForIdRoot(root), value: extension },
    { node: el, edit: "id" },
  );
}

/**
 * The document's own `<id>` and `<setId>`: an extension-less one is replaced like a person-role one
 * ({@link replaceRoot}), as an identifier of category (R), so a `setId` that repeats the `id` still
 * repeats it. One with an extension is left as the envelope always was, and counted.
 */
function actEnvelopeId(out: CcdaLocusAccumulator, el: Element, path: string): void {
  const root = attr(el, "root");
  if (!isExtensionless(el) || root === undefined || root.length === 0) return;
  nameAttributes(out, el, ["root", "extension"]);
  replaceRoot(out, el, path, root, SAFE_HARBOR_CATEGORIES.OTHER_UNIQUE_ID);
}

/**
 * Extract calendar-date loci from a `<birthTime>` / `<time>` / `<effectiveTime>`: generalized to year.
 * A `<birthTime>` is a person's date of birth wherever CDA places it, so its loci carry the marker
 * that removes a year showing an age over 89.
 */
function actDate(out: CcdaLocusAccumulator, el: Element, path: string, dateOfBirth = false): void {
  // The date rule's subject is the timestamp and the `xsi:type` that says whether it is a calendar one at
  // all. Both are named on every branch, including the dosing-period branch, which is a decision about
  // them ("this is an interval, not a date, so it is retained") rather than a position nothing reached.
  nameAttributes(out, el, ["value"]);
  nameAttributeNS(out, el, XSI_NS, "type");
  const xt = xsiType(el);
  if (xt !== undefined && PERIOD_TYPES.some((p) => xt.startsWith(p))) return; // dosing period, not a date
  const own = attr(el, "value");
  if (own !== undefined) {
    push(
      out,
      {
        path,
        kind: "date",
        category: SAFE_HARBOR_CATEGORIES.DATES,
        ...(dateOfBirth ? { dateOfBirth: true } : {}),
        value: own,
      },
      { node: el, edit: "date-value" },
    );
  }
  for (const bound of ["low", "high", "center"] as const) {
    for (const c of children(el, bound)) {
      nameAttributes(out, c, ["value"]);
      const v = attr(c, "value");
      if (v === undefined) continue;
      push(
        out,
        {
          path: join(path, bound),
          kind: "date",
          category: SAFE_HARBOR_CATEGORIES.DATES,
          ...(dateOfBirth ? { dateOfBirth: true } : {}),
          value: v,
        },
        { node: c, edit: "date-value" },
      );
    }
  }
}

/**
 * Fail closed on **direct character text** carried by a recognized coded/structural element: its own
 * coded attributes (`@code` / `@root` / `@extension`) are structure and stay, but a CD/CE element in
 * conformant HL7 v3 has no direct text, so any that appears is unrecognized content and is blocked. This
 * keeps the fail-closed guarantee uniform: a retained element passes through neither an unhandled child
 * (the sweep descends) nor stray direct text (blocked here).
 */
function blockRetainedText(out: CcdaLocusAccumulator, el: Element, path: string): void {
  nameText(out, el);
  const dt = directText(el);
  if (dt.length === 0) return;
  push(out, { path, kind: "unknown", value: dt }, { node: el, edit: "block-text" });
}

/**
 * Fail closed on an unrecognized element that carries a value: block its direct text + value attrs.
 *
 * **The decision is partial by design and the measurement says so.** The rule's subject is the direct
 * text and the three value-carrying attributes below; an unrecognized element's *other* attributes are
 * neither blocked nor decided here, so they are handed through and the enumeration counts each one.
 */
function blockUnknown(out: CcdaLocusAccumulator, el: Element, path: string): void {
  nameAttributes(out, el, ["value", "extension", "root"]);
  nameText(out, el);
  const dt = directText(el);
  const hasVal = hasAttr(el, "value") || hasAttr(el, "extension") || hasAttr(el, "root");
  if (dt.length === 0 && !hasVal) return; // pure structural wrapper, nothing to block here
  // Omit the category to force the engine's fail-closed block (category R).
  push(out, { path, kind: "unknown", value: dt }, { node: el, edit: "block" });
}

/**
 * Recursively sweep a header person participation, applying the mapped element rules, retaining
 * recognized coded/administrative elements untouched, and **failing closed** on everything else.
 */
function sweep(out: CcdaLocusAccumulator, el: Element, path: string): void {
  for (const { el: childEl, path: seg } of childSegments(out.segments, el)) {
    const childPath = join(path, seg);
    if (childEl.namespaceURI !== V3_NS) {
      // Foreign / sdtc namespace: unrecognized structure. Fail closed on any value, then descend.
      blockUnknown(out, childEl, childPath);
      sweep(out, childEl, childPath);
      continue;
    }
    const ln = childEl.localName ?? "";
    const rule = CCDA_LOCUS_MAP[ln];
    if (rule !== undefined) {
      // The map NAMES this element, so the positions its rule reaches are examined whatever the rule
      // then recorded: a `nullFlavor`-only `<id>` and a dosing-interval `<effectiveTime>` are both
      // decisions reached. Each rule below names the positions it actually reaches, and only those.
      switch (rule.mode) {
        case "name":
          actName(out, childEl, childPath);
          break;
        case "telecom":
          actTelecom(out, childEl, childPath);
          break;
        case "addr":
          actAddr(out, childEl, childPath);
          break;
        case "date":
          actDate(out, childEl, childPath, ln === "birthTime");
          break;
        case "id":
          actId(out, childEl, childPath);
          break;
      }
      continue; // mapped element handled as a unit: do not descend
    }
    if (isRetainedCcdaElement(ln)) {
      // Recognized coded/structural element: its coded attributes are retained (over-scrub guard), but
      // (a) block any stray direct text on it: a conformant CD/CE has none, so it is unrecognized
      // content, and (b) descend, since a `<code>` may wrap a free-text `<originalText>` and a `*Code`
      // could nest a `<name>`; neither may ride through because their parent was recognized.
      // Recognizing the element is a decision about ITS OWN positions (the over-scrub guard keeps its
      // coded attributes on purpose), and about nothing below it: the descent decides that separately.
      nameOwnPositions(out, childEl);
      blockRetainedText(out, childEl, childPath);
      sweep(out, childEl, childPath);
      continue;
    }
    // Wrapper or unknown: block any direct PHI text/value, then descend to sweep nested loci.
    blockUnknown(out, childEl, childPath);
    sweep(out, childEl, childPath);
  }
}

/** The code system a CDA `@codeSystem` OID names, as the shared age code set knows it. */
function cdaCodeSystem(oid: string | undefined): ObservationCodeSystem {
  if (oid === undefined || oid === "") return "unstated";
  if (oid === "2.16.840.1.113883.6.1") return "loinc";
  if (oid === "2.16.840.1.113883.6.96") return "snomed";
  return "other";
}

/** `true` when an `<observation>`'s own `<code>` names an age (the C-CDA Age Observation, a LOINC age). */
function isAgeObservation(observation: Element): boolean {
  return children(observation, "code").some((code) => {
    const value = attr(code, "code");
    return value !== undefined && isAgeCode(cdaCodeSystem(attr(code, "codeSystem")), value);
  });
}

/** Emit one age locus for an element carrying a `PQ` `@value`, with its `@unit`. */
function pushAge(out: CcdaLocusAccumulator, el: Element, path: string): void {
  nameAttributes(out, el, ["value", "unit"]);
  const value = attr(el, "value");
  if (value === undefined) return;
  push(
    out,
    {
      path,
      kind: "age",
      category: SAFE_HARBOR_CATEGORIES.DATES,
      ageUnit: attr(el, "unit") ?? "",
      value,
    },
    { node: el, edit: "age-value" },
  );
}

/**
 * Extract the age loci of an age observation: its `<value>` given as a `PQ` (`@value` and `@unit`),
 * or as an `IVL_PQ` whose `low` / `high` / `center` bounds carry one each. An age held as a number,
 * which §164.514(b)(2)(i)(C) aggregates over 89.
 */
function actAgeObservation(out: CcdaLocusAccumulator, observation: Element, path: string): void {
  for (const { el, path: seg } of childSegments(out.segments, observation)) {
    if (el.namespaceURI !== V3_NS || el.localName !== "value") continue;
    const valuePath = join(path, seg);
    nameAttributeNS(out, el, XSI_NS, "type");
    pushAge(out, el, valuePath);
    for (const bound of ["low", "high", "center"] as const) {
      for (const c of children(el, bound)) pushAge(out, c, join(valuePath, bound));
    }
  }
}

/**
 * Fail closed on **every** narrative `<text>` element anywhere in the body: section-level, nested
 * subsection, and entry-level alike, while retaining all coded clinical structure (codes, values,
 * units, statuses, dosing periods) untouched. Blocking a `<text>` never touches the coded siblings that
 * carry the clinical meaning, so this is strictly leak-safe and never an over-scrub: a `<text>` holds
 * human-readable narrative (or a reference into it), never a clinical value.
 */
function blockNarrative(out: CcdaLocusAccumulator, el: Element, path: string): void {
  for (const { el: child, path: seg } of childSegments(out.segments, el)) {
    const childPath = join(path, seg);
    if (child.namespaceURI === V3_NS && (child.localName ?? "") === "text") {
      const narrative = text(child);
      if (narrative === undefined) continue; // empty narrative: nothing to block
      nameText(out, child);
      push(
        out,
        {
          path: childPath,
          kind: "freetext",
          category: SAFE_HARBOR_CATEGORIES.OTHER_UNIQUE_ID,
          value: narrative,
        },
        { node: child, edit: "clear-element" },
      );
      continue; // do not descend into a blocked narrative block
    }
    if (child.namespaceURI === V3_NS && (child.localName ?? "") === "id") {
      // An extension-less `<id>` naming a root the header replaced is the same identifier: it gets the
      // same replacement, so the link holds and the root does not survive here. Any other `<id>` in the
      // body is a clinical record id and is handed through and counted, as the body always was.
      const root = attr(child, "root");
      const category = root === undefined ? undefined : out.replacedRoots.get(root);
      if (root !== undefined && category !== undefined && isExtensionless(child)) {
        nameAttributes(out, child, ["root", "extension"]);
        replaceRoot(out, child, childPath, root, category);
      }
    }
    if (child.namespaceURI === V3_NS && (child.localName ?? "") === "birthTime") {
      // A person's date of birth in the body: a relative's in a family history, the subject's of an
      // entry. The same rule as the header's, so a year that shows an age over 89 goes.
      actDate(out, child, childPath, true);
      continue;
    }
    if (
      child.namespaceURI === V3_NS &&
      (child.localName ?? "") === "observation" &&
      isAgeObservation(child)
    ) {
      // An age observation's value is an age held as a number. Its narrative and nested entries are
      // still reached by the descent below.
      actAgeObservation(out, child, childPath);
    }
    // Descend to reach nested / entry-level narrative, over segments composed exactly as the header
    // sweep composes its own ({@link childSegments}). This descent runs over the clinical body, which
    // is where same-named siblings are the norm: a `structuredBody` is a run of `<component>`s and a
    // `<section>` a run of `<entry>`s, so without the shared index every section's narrative
    // aggregates into a single manifest row and the artifact stops saying *which* narratives were
    // blocked.
    blockNarrative(out, child, childPath);
  }
}

/** `true` for a character-data node: a text node or a CDATA section. */
function isCharacterData(node: Node): node is CharacterData {
  return node.nodeType === TEXT_NODE || node.nodeType === CDATA_SECTION_NODE;
}

/**
 * `true` when an `<originalText>` holds text: a text node or a CDATA section with more than white
 * space in it, directly or in a child element at any depth, a `<reference>` aside. An
 * `<originalText>` that only wraps a `<reference>` into the narrative holds none.
 *
 * @internal
 */
export function holdsOriginalText(el: Element): boolean {
  for (let n = el.firstChild; n !== null; n = n.nextSibling) {
    if (isCharacterData(n) && n.data.trim() !== "") return true;
    if (
      n.nodeType === ELEMENT_NODE &&
      !isReference(n as Element) &&
      holdsOriginalText(n as Element)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * `true` for a `<reference>` (in any namespace): the pointer into the narrative an `<originalText>`
 * keeps.
 *
 * @internal
 */
export function isReference(el: Element): boolean {
  return el.localName === "reference";
}

/**
 * The locus segment of a `displayName` attribute: `displayName`, or `prefix:displayName` for one in a
 * namespace, the prefix bounded as an element name is, so two on one element never share a row.
 */
function displayNameSegment(attribute: Attr): string {
  const prefix = attribute.prefix;
  return prefix === null || prefix === ""
    ? "displayName"
    : `${safeLocusToken(prefix, "xmlName")}:displayName`;
}

/**
 * `true` for a `displayName` attribute in any namespace (`@displayName`, `@sdtc:displayName`).
 *
 * @internal
 */
export function isDisplayNameAttribute(attribute: Attr): boolean {
  return attribute.localName === "displayName";
}

/**
 * Decide the **display text beside a code**, wherever the output would carry it: every `@displayName`
 * (header, envelope and body alike) and the text of every `<originalText>` no other rule already
 * reached. Each is a display-text locus, removed by the engine and recorded
 * (`DEID_DISPLAY_TEXT_REMOVED`) unless the caller set `keepDisplayText`; the code beside it is kept.
 * An `<originalText>` in the header is blocked by the person sweep, which is left as it is. Nothing
 * below an element the applier empties is visited, and paths are composed as the sweeps compose them
 * ({@link childSegments}).
 *
 * `@displayName` is optional on every CDA coded datatype (the CDA R2 schema declares it optional on
 * `CD` and every type derived from it), so removing it leaves each code valid.
 */
function decideDisplayTextEverywhere(
  out: CcdaLocusAccumulator,
  parent: Element,
  path: string,
): void {
  for (const { el, path: seg } of childSegments(out.segments, parent)) {
    const childPath = join(path, seg);
    const attributes = el.attributes;
    for (let i = 0; i < attributes.length; i += 1) {
      const attribute = attributes.item(i);
      if (attribute === null || !isDisplayNameAttribute(attribute)) continue;
      named(out, el).attributes.add(attribute);
      push(
        out,
        {
          path: `${childPath}@${displayNameSegment(attribute)}`,
          ...DISPLAY_TEXT_LOCUS,
        },
        { node: el, edit: "display-name" },
      );
    }
    // Read by its local name in any namespace, so an `<originalText>` under a foreign prefix is
    // removed too rather than handed through.
    if (
      el.localName === "originalText" &&
      out.named.get(el)?.text !== true &&
      holdsOriginalText(el)
    ) {
      nameText(out, el);
      named(out, el).characterData = true;
      // Every child element but a `<reference>` goes with the text, so none of it is handed through.
      for (const child of childElements(el)) if (!isReference(child)) nameWholeElement(out, child);
      push(out, { path: childPath, ...DISPLAY_TEXT_LOCUS }, { node: el, edit: "original-text" });
    }
    if (out.named.get(el)?.subtree !== true) decideDisplayTextEverywhere(out, el, childPath);
  }
}

/** Handle the document body `<component>`: all narrative fails closed; unstructured `nonXMLBody` blocks. */
function handleBody(out: CcdaLocusAccumulator, componentEl: Element, path: string): void {
  for (const sb of children(componentEl, "structuredBody")) {
    // Retain every coded entry untouched (the over-scrub guard); block every narrative <text> (fail closed).
    blockNarrative(out, sb, join(path, "structuredBody"));
  }
  for (const nx of children(componentEl, "nonXMLBody")) {
    for (const t of children(nx, "text")) {
      // Fail closed on unstructured content (an opaque base64 blob can carry any PHI, un-de-identifiable).
      nameText(out, t);
      push(
        out,
        {
          path: join(path, "nonXMLBody/text"),
          kind: "freetext",
          category: SAFE_HARBOR_CATEGORIES.OTHER_UNIQUE_ID,
          value: text(t) ?? "",
        },
        { node: t, edit: "clear-element" },
      );
    }
  }
}

/**
 * Walk a parsed CDA document element (`ClinicalDocument`) and extract every PHI-bearing (or fail-closed)
 * locus, structurally, from the CDA header participations and the section narrative. Never mutates the
 * tree: the applier writes onto it after the engine transforms the loci.
 *
 * The document is also **enumerated**: every value-bearing position it hands through that no rule above
 * named is counted and located as an unexamined residual. That is where the retained clinical body's
 * entry dates, entry ids, in-entry performer names and family-history relative demographics show up, and
 * the document envelope's own values with them. Nothing is transformed on account of the measurement.
 *
 * @param root - The `ClinicalDocument` DOM element (from `parseSecureXml(...).documentElement`).
 * @returns The loci (for the engine), their index-aligned write-back coordinates, and the unexamined
 *   residual positions the pass hands through.
 * @throws {@link DeidError} `DEID_POSITIONS_UNENUMERABLE` when the document's value-bearing positions
 *   cannot be enumerated: the pass fails rather than emit a zero or a partial count.
 * @example
 * ```ts
 * import { parseSecureXml, resolveLimits } from "@cosyte/ccda";
 * import { extractCcdaLoci } from "@cosyte/deid/ccda";
 *
 * const dom = parseSecureXml(xml, resolveLimits(undefined), () => {});
 * const { loci } = extractCcdaLoci(dom.documentElement);
 * loci.length; // number of located candidate values
 * ```
 */
export function extractCcdaLoci(root: Element): CcdaExtraction {
  const out: CcdaLocusAccumulator = {
    loci: [],
    coords: [],
    named: new Map<Element, NamedPositions>(),
    replacedRoots: new Map<string, SafeHarborCategory>(),
    rootWritten: new Set<Element>(),
    segments: new Map<Element, readonly ChildSegment[]>(),
  };
  // The body is walked after the header, so every root the header replaces is known when the body
  // meets the same root. CDA puts the body last anyway; this holds for a document that does not.
  const bodies: { el: Element; path: string }[] = [];
  for (const { el, path } of childSegments(out.segments, root)) {
    if (el.namespaceURI !== V3_NS) {
      blockUnknown(out, el, path);
      sweep(out, el, path);
      continue;
    }
    const ln = el.localName ?? "";
    if (ln === "effectiveTime") {
      actDate(out, el, path); // the document (service-related) date
      continue;
    }
    if (ln === "id" || ln === "setId") {
      actEnvelopeId(out, el, path); // the document's own identifier, replaced when it has no extension
      continue;
    }
    // Document envelope: the STRUCTURE is retained (like HL7's MSH), which names no position inside it,
    // so its own values are enumerated below rather than passing through in silence.
    if (CCDA_ENVELOPE_ELEMENTS.has(ln)) continue;
    if (ln === "component") {
      bodies.push({ el, path });
      continue;
    }
    // Every header participation (and any unknown top-level element) → the fail-closed person sweep.
    blockUnknown(out, el, path);
    sweep(out, el, path);
  }
  for (const { el, path } of bodies) handleBody(out, el, path);
  // Last, once every root the header replaced is known: the same root anywhere else is replaced too.
  replaceRootsEverywhere(out, root, "");
  // And the display text beside every code the output keeps.
  decideDisplayTextEverywhere(out, root, "");

  const residuals = new UnexaminedResidualBuilder();
  const rootName = safeLocusToken(root.localName ?? "", "xmlName");
  enumerateOrFail(rootName, () => {
    // The root element's own positions print under its name; its children print from the same empty
    // base the sweep composes their loci from, so an enumerated position and a locus agree on "where".
    recordUnexaminedCcdaPositions(residuals, root, rootName, "", out.named, out.segments);
  });
  return { loci: out.loci, coords: out.coords, unexaminedResiduals: residuals.build() };
}

/** What the pass decided about, position by position, keyed by the element each decision was about. */
type CcdaCoverage = ReadonlyMap<Element, NamedPositions>;

/** `true` when an attribute name is an XML namespace declaration rather than a document value. */
function isNamespaceDeclaration(name: string): boolean {
  return name === "xmlns" || name.startsWith("xmlns:");
}

/**
 * Enumerate every value-bearing position of one element and record the ones no locus rule named.
 *
 * A **position** here is one attribute of an element, or the element's own run of direct character text.
 * Both are places a value sits, and both are enumerated at their own coordinates: `…/observation@classCode`
 * names the attribute, `…/observation/value` names the text. XML **namespace declarations are not
 * document values** and are excluded; every other attribute is enumerated, an OID root and a code system
 * included, because a position nothing examined is counted whether or not it looks like an identifier.
 *
 * **The exclusion is per position, not per element**, which is the whole point of the unit: an element a
 * rule reached at one attribute keeps every other attribute in the measurement, because the rule decided
 * nothing about them and they are handed through exactly as they arrived.
 *
 * The attribute name is **bounded before it is interpolated**, exactly as an element name is: an XML
 * attribute name is unbounded by the specification, so it is only an identifier by convention.
 */
function recordOwnPositions(
  residuals: UnexaminedResidualBuilder,
  el: Element,
  path: string,
  covered: CcdaCoverage,
): void {
  const decided = covered.get(el);
  const attributes = el.attributes;
  for (let i = 0; i < attributes.length; i += 1) {
    const attribute = attributes.item(i);
    if (attribute === null) continue;
    if (isNamespaceDeclaration(attribute.name) || attribute.value.length === 0) continue;
    if (decided?.attributes.has(attribute) === true) continue;
    residuals.record(`${path}@${safeLocusToken(attribute.name, "xmlName")}`);
  }
  if (decided?.text !== true && directText(el).length > 0) residuals.record(path);
}

/**
 * The locus segment naming one **non-element child node** of an element by the kind of carrier it is.
 *
 * The DOM's own node names for these begin with `#`, which no XML `Name` may contain, so a character-data
 * position can never be mistaken for a child element (`/name`) or an attribute (`@name`).
 *
 * **The three named kinds are the whole space an element child can be** once elements and text nodes are
 * taken out: the hardened DOM this walk runs on refuses every other node kind as a child of an element,
 * which a test pins by asking it to accept one. The `default` is therefore not a case that fires today
 * but the **fail-safe for a DOM that admits one**: such a node would still be a carrier the serializer
 * re-emits, so it keeps its count and loses only its "where" rather than going uncounted, which is the
 * first fail-safe applied to a node kind instead of to a token.
 */
function characterDataSegment(node: Node): string {
  switch (node.nodeType) {
    case CDATA_SECTION_NODE:
      return "#cdata-section";
    case COMMENT_NODE:
      return "#comment";
    case PROCESSING_INSTRUCTION_NODE: {
      // The target is a document-derived name, so it is bounded exactly as an element name is.
      const target = safeLocusToken((node as { target?: string }).target ?? "", "xmlName");
      return `#processing-instruction/${target}`;
    }
    default:
      return `#${WITHHELD_LOCUS_TOKEN}`;
  }
}

/**
 * Enumerate the **character data an element carries in a node kind the rules do not read**, and record
 * every non-empty one.
 *
 * An element's value does not only arrive as text nodes. XML delivers the same character data as a
 * **CDATA section**, and `@cosyte/ccda` preserves comments and processing instructions and re-emits all
 * three verbatim, so each is a value the pass hands through. None is reachable by any rule here: the
 * locus map reads attributes and `directText`, and `directText` sums text nodes alone because the
 * applier's removal does. So these positions are unexamined whatever the rules decided about the
 * element's text, and two edits remove them: one that deletes every child node, which is why the caller
 * checks that first ({@link EDIT_REMOVES_EVERY_CHILD_NODE}), and the removal of an `<originalText>`'s
 * display text, which deletes every one of them (`characterDataRemoved`).
 *
 * Text nodes are excluded here and only here: they are the element's own direct text and are already
 * counted, at the element's own path, by {@link recordOwnPositions}.
 */
function recordOwnCharacterData(
  residuals: UnexaminedResidualBuilder,
  el: Element,
  path: string,
  characterDataRemoved: boolean,
): void {
  const nodes = el.childNodes;
  for (let i = 0; i < nodes.length; i += 1) {
    const n = nodes[i];
    if (n === null || n === undefined) continue;
    // An element and a text node are counted elsewhere, and an edit that removes every non-element
    // child node hands none of them through.
    if (characterDataRemoved || n.nodeType === ELEMENT_NODE || n.nodeType === TEXT_NODE) continue;
    if ((n.nodeValue ?? "").trim().length === 0) continue; // carries no value: not a residual
    residuals.record(join(path, characterDataSegment(n)));
  }
}

/**
 * Recurse the tree, recording each element's own unexamined positions in document order.
 *
 * `ownPath` names the element itself and `childBase` is what its children's segments hang off; the two
 * differ only at the root, whose own positions print under `ClinicalDocument` while its children print
 * from the empty base the sweep composes their loci from.
 */
function recordUnexaminedCcdaPositions(
  residuals: UnexaminedResidualBuilder,
  el: Element,
  ownPath: string,
  childBase: string,
  covered: CcdaCoverage,
  segments: SegmentCache,
): void {
  recordOwnPositions(residuals, el, ownPath, covered);
  // An edit that deletes every child node of this element (a cleared `<name>`, a blocked narrative
  // `<text>`) leaves nothing below it for anything else to have missed. Every other edit hands something
  // below through, so the descent continues under it - an `<addr>` keeps its state / country children.
  if (covered.get(el)?.subtree === true) return;
  recordOwnCharacterData(residuals, el, ownPath, covered.get(el)?.characterData === true);
  for (const { el: child, path: seg } of childSegments(segments, el)) {
    const childPath = join(childBase, seg);
    recordUnexaminedCcdaPositions(residuals, child, childPath, childPath, covered, segments);
  }
}
