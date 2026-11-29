/**
 * The HL7 v2 **applier**: writes the engine's transformed loci back onto a **deep clone** of the
 * message's raw segment tree and reconstructs a fresh, independent {@link Hl7Message}. The caller's
 * input message is never mutated; every field the extractor did not touch is cloned **byte-faithfully**
 * (escape overlay included), so structured clinical values survive the over-scrub test unchanged.
 *
 * Removal is clean: a redacted or blocked field's repetitions are dropped to `[]` (it serializes as an
 * empty field), never zero-length-padded into `^^^` residue. A pseudonymized identifier replaces only
 * the id-number component (CX.1); a generalized address keeps only the Safe Harbor 3-digit ZIP, and an
 * address under the §164.514(e)(2)(ii) geographic retention class keeps only the town or city, the
 * State and the whole zip code. A locus the profile's retention set kept carries the `none` edit and is
 * not written at all, so it survives byte-identical.
 *
 * @packageDocumentation
 */

import { Hl7Message, type RawSegment } from "@cosyte/hl7";

import type { TransformedLocus } from "../locus.js";
import type { Hl7Coord } from "./extract.js";
import { isIdentifierTypeCode } from "./locus-map.js";

/** Mutable mirror of `@cosyte/hl7`'s readonly `RawComponent`. */
interface MutComponent {
  subcomponents: string[];
  rawSubcomponents?: (string | undefined)[];
}
/** Mutable mirror of `RawRepetition`. */
interface MutRepetition {
  components: MutComponent[];
}
/** Mutable mirror of `RawField`. */
interface MutField {
  repetitions: MutRepetition[];
  isNull: boolean;
}
/** Mutable mirror of `RawSegment`. */
interface MutSegment {
  name: string;
  fields: MutField[];
}

/** Deep-clone one readonly component, preserving the escape-fidelity overlay when present. */
function cloneComponent(c: {
  readonly subcomponents: readonly string[];
  readonly rawSubcomponents?: readonly (string | undefined)[];
}): MutComponent {
  const out: MutComponent = { subcomponents: [...c.subcomponents] };
  if (c.rawSubcomponents !== undefined) out.rawSubcomponents = [...c.rawSubcomponents];
  return out;
}

/** Deep-clone the whole readonly raw segment tree into an independent mutable tree. */
function cloneSegments(segments: readonly RawSegment[]): MutSegment[] {
  return segments.map((seg) => ({
    name: seg.name,
    fields: seg.fields.map((f) => ({
      isNull: f.isNull,
      repetitions: f.repetitions.map((r) => ({ components: r.components.map(cloneComponent) })),
    })),
  }));
}

/** A single-value field body: one repetition, one component, one subcomponent. */
function singleValueField(value: string): MutField {
  return { isNull: false, repetitions: [{ components: [{ subcomponents: [value] }] }] };
}

/** An empty component (`{ subcomponents: [""] }`): a placeholder slot in a rebuilt composite. */
function emptyComponent(): MutComponent {
  return { subcomponents: [""] };
}

/** Apply a whole-field edit: clear the field (removed/blocked) or replace it with a single value. */
function applyWholeField(field: MutField, t: TransformedLocus): void {
  if (t.value === null) {
    field.repetitions = []; // removed / blocked → empty field
  } else {
    field.repetitions = singleValueField(t.value).repetitions;
  }
}

/**
 * Apply an id-number edit: rebuild the target repetition from the replaced number (CX.1), the assigning
 * authority (CX.4) and a type code (CX.5) that HL7 Table 0203 defines. Every other component goes: the
 * check digit and its scheme, the assigning facility, the effective and expiration dates, the
 * jurisdiction and the agency, and anything past them. A type code the table does not hold goes too, so
 * a value written where a code belongs is never kept. A blocked number leaves CX.1 empty.
 */
function applyIdNumber(field: MutField, rep: number, t: TransformedLocus): void {
  const repetition = field.repetitions[rep];
  if (repetition === undefined) return;
  const [, , , authority, typeCode] = repetition.components;
  const rebuilt: MutComponent[] = [
    { subcomponents: [t.value ?? ""] },
    emptyComponent(),
    emptyComponent(),
    authority ?? emptyComponent(),
    typeCode !== undefined && isIdentifierTypeCode(typeCode) ? typeCode : emptyComponent(),
  ];
  // No empty component is left at the end, so the repetition writes no trailing delimiters.
  while (rebuilt.length > 1 && isEmpty(rebuilt[rebuilt.length - 1])) rebuilt.pop();
  repetition.components = rebuilt;
}

/** `true` when a component holds no value in any subcomponent. */
function isEmpty(component: MutComponent | undefined): boolean {
  return component === undefined || component.subcomponents.every((s) => s.length === 0);
}

/**
 * Apply a **date-field** edit: rewrite ONE repetition, never the whole field.
 *
 * A transformed value becomes the whole repetition: every sibling component after the date (a
 * degree-of-precision marker, or anything else written there) is removed with it. A blocked value
 * empties the locus at its own unit: when the field carries a single repetition the field itself is
 * emptied, position preserved
 * and no component residue left behind; when it repeats, only the offending repetition is emptied, so
 * a sibling repetition keeps both its bytes and its ordinal.
 */
function applyDateField(field: MutField, rep: number, t: TransformedLocus): void {
  const repetition = field.repetitions[rep];
  if (repetition === undefined) return;
  if (t.value === null) {
    if (field.repetitions.length === 1) {
      field.repetitions = []; // blocked → empty field, nothing left behind
      return;
    }
    repetition.components = [emptyComponent()];
    return;
  }
  // The reduced date is the whole repetition: a component after it (a degree of precision, or a value
  // in a shape the date type does not have) is not kept beside it.
  repetition.components = [{ subcomponents: [t.value] }];
}

/**
 * Apply a **date-component** edit: rewrite exactly one component of one repetition. The field that
 * contains it is never emptied, and every sibling component keeps its bytes and its ordinal, so
 * reading component `n` after the pass yields what it yielded before at every `n` the pass did not act
 * on. A blocked value leaves an empty component in place rather than deleting it, so nothing shifts.
 */
function applyDateComponent(
  field: MutField,
  rep: number,
  component: number | undefined,
  t: TransformedLocus,
): void {
  const repetition = field.repetitions[rep];
  if (repetition === undefined || component === undefined) return;
  const index = component - 1;
  if (index < 0 || index >= repetition.components.length) return;
  repetition.components[index] = { subcomponents: [t.value ?? ""] };
}

/**
 * Apply a **coded-text** edit: empty the display text of a coded element at its own unit, and only
 * when the engine removed it (a kept one is written as it arrived). A text component of a `CE` or
 * `CWE` field becomes one empty component, every subcomponent and its escape overlay with it; a text
 * subcomponent of a coded component becomes empty, its escape overlay with it, so the original bytes
 * can never be written back. Every sibling keeps its bytes and its ordinal.
 */
function applyCodedText(field: MutField, coord: Hl7Coord, t: TransformedLocus): void {
  if (t.disposition === "retained") return;
  const repetition = field.repetitions[coord.rep];
  // Stryker disable next-line ConditionalExpression: the extractor gives every coded-text coordinate a component, and one with none indexes no slot the writer reads
  if (repetition === undefined || coord.component === undefined) return;
  const index = coord.component - 1;
  const component = repetition.components[index];
  if (component === undefined) return;
  if (coord.subcomponent === undefined) {
    repetition.components[index] = emptyComponent();
    return;
  }
  // A subcomponent past the end holds nothing to empty; writing one there adds an empty slot, which
  // the writer drops.
  const sub = coord.subcomponent - 1;
  component.subcomponents[sub] = "";
  if (component.rawSubcomponents !== undefined) component.rawSubcomponents[sub] = undefined;
}

/**
 * The five XAD slots a §164.514(e)(2)(ii) address can occupy after the reduction, all empty. Street
 * (1), other designation (2), country (6), address type (7), other geographic designation (8), county
 * or parish (9), census tract (10) and every later component are **gone**: the array is rebuilt at
 * length five, so a component the clause does not name cannot survive by not being written to.
 */
function emptyAddressSlots(): MutComponent[] {
  return [emptyComponent(), emptyComponent(), emptyComponent(), emptyComponent(), emptyComponent()];
}

/**
 * Apply an **address-part** edit: keep one §164.514(e)(2)(ii) part (town or city at XAD.3, State at
 * XAD.4, the whole zip code at XAD.5) at its own component.
 *
 * The repetition is **reduced first**, once, to the five empty slots above, so the reduction is a
 * property of the repetition rather than of the parts that happened to be emitted for it: an address
 * with no city still loses its street. `reduced` is what makes it once, keyed on the repetition's own
 * coordinate, and it holds the repetition so the fail-closed sweep at the end of the pass can find it.
 */
function applyAddressPart(
  field: MutField,
  coord: Hl7Coord,
  t: TransformedLocus,
  reduced: Map<string, MutRepetition>,
): void {
  const repetition = field.repetitions[coord.rep];
  if (repetition === undefined || coord.component === undefined) return;
  const key = `${String(coord.segIndex)}:${String(coord.field)}:${String(coord.rep)}`;
  if (!reduced.has(key)) {
    repetition.components = emptyAddressSlots();
    reduced.set(key, repetition);
  }
  const index = coord.component - 1;
  if (index < 0 || index >= repetition.components.length) return;
  // A blocked part writes an empty component rather than its value: the engine refused to keep it,
  // and the reduction has already removed everything the pass did not positively decide to keep.
  repetition.components[index] = { subcomponents: [t.value ?? ""] };
}

/** Apply an address edit: keep only the generalized 3-digit ZIP at XAD.5; drop every finer component. */
function applyAddressZip(field: MutField, rep: number, t: TransformedLocus): void {
  const repetition = field.repetitions[rep];
  if (repetition === undefined) return;
  if (t.value === null) {
    // Fail closed: no generalizable ZIP → drop the whole address repetition (street/city/county gone).
    repetition.components = [];
    return;
  }
  // Street (1), other (2), city (3), state (4) dropped; only the safe 3-digit ZIP (5) retained.
  repetition.components = [
    emptyComponent(),
    emptyComponent(),
    emptyComponent(),
    emptyComponent(),
    { subcomponents: [t.value] },
  ];
}

/**
 * Write the engine's transformed loci back onto a clone of `original` and return a fresh
 * {@link Hl7Message}. `transformed` and `coords` are index-aligned (both preserve extraction order).
 *
 * @param original - The parsed message to de-identify (never mutated).
 * @param transformed - The engine's transformed loci, in extraction order.
 * @param coords - The write-back coordinates, index-aligned with `transformed`.
 * @returns A new, independent de-identified {@link Hl7Message}.
 * @example
 * ```ts
 * import { parseHL7 } from "@cosyte/hl7";
 * import { extractHl7Loci, applyHl7 } from "@cosyte/deid/hl7";
 * import { deidentify } from "@cosyte/deid";
 *
 * const msg = parseHL7(raw);
 * const { loci, coords } = extractHl7Loci(msg);
 * const { document } = deidentify({ loci }, { context });
 * const clean = applyHl7(msg, document.loci, coords);
 * clean.toString(); // spec-clean, transformed HL7
 * ```
 */
export function applyHl7(
  original: Hl7Message,
  transformed: readonly TransformedLocus[],
  coords: readonly Hl7Coord[],
): Hl7Message {
  const segments = cloneSegments(original.rawSegments);
  // The address repetitions an `address-part` edit reduced, so the reduction happens once per
  // repetition and the fail-closed sweep below can revisit them.
  const reducedAddresses = new Map<string, MutRepetition>();

  for (let i = 0; i < coords.length; i += 1) {
    const coord = coords[i];
    const t = transformed[i];
    if (coord === undefined || t === undefined) continue;
    const seg = segments[coord.segIndex];
    // MSH carries the field separator in its first position, so its raw slot for HL7 field N is
    // N - 1: the same offset the parser's own field accessor applies. Every other segment is 1-indexed
    // with a name placeholder at slot 0.
    const slot = seg?.name === "MSH" ? coord.field - 1 : coord.field;
    const field = seg?.fields[slot];
    if (field === undefined) continue;

    switch (coord.edit) {
      case "whole-field":
        applyWholeField(field, t);
        break;
      case "id-number":
        applyIdNumber(field, coord.rep, t);
        break;
      case "address-zip":
        applyAddressZip(field, coord.rep, t);
        break;
      case "address-part":
        applyAddressPart(field, coord, t, reducedAddresses);
        break;
      case "date-field":
        applyDateField(field, coord.rep, t);
        break;
      case "date-component":
        applyDateComponent(field, coord.rep, coord.component, t);
        break;
      case "coded-text":
        applyCodedText(field, coord, t);
        break;
      case "none":
        // A locus the profile's retention set kept: byte-identical is the whole point, so nothing is
        // written back. A whole-field write would flatten its components/repetitions into one value.
        break;
    }
  }

  // Fail closed on a reduced address that kept NOTHING: every part the engine was asked about came
  // back blocked, so the repetition is dropped outright rather than left as empty component residue.
  // A partially retained address is never emitted, and nothing here was recorded as retained.
  for (const repetition of reducedAddresses.values()) {
    if (repetition.components.every((c) => c.subcomponents.every((s) => s.length === 0))) {
      repetition.components = [];
    }
  }

  return new Hl7Message({
    segments,
    encodingCharacters: original.encodingCharacters,
    version: original.version,
    warnings: [],
  });
}
