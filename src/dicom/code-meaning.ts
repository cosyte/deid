/**
 * Remove every **Code Meaning `(0008,0104)`** the delegated pass would keep, at any depth.
 *
 * Code Meaning is the `LO` text beside a Code Value `(0008,0100)` and its Coding Scheme Designator
 * `(0008,0102)` in every item of a code sequence. It is free text: a person types it, or a system
 * copies it from a local code list, so it can carry a name, a date or a place. PS3.15 Table E.1-1 has
 * no row for it, and none for many sequences that hold it (Procedure Code Sequence `(0008,1032)`,
 * Requested Procedure Code Sequence `(0032,1064)`, Anatomic Region Sequence `(0008,2218)` and more),
 * so the Basic Profile keeps those sequences and walks their items, keeping the Code Meaning in each.
 * The table is the minimum the profile requires, and its first note leaves every other identifying
 * value to the de-identifier. So this adapter removes each Code Meaning the pass would keep, records
 * each removal `removed` under its own position, and returns a warning that names the removal as going
 * beyond Table E.1-1. The Code Value and the Coding Scheme Designator, which carry the clinical
 * meaning, are kept. No Annex E option keeps a Code Meaning here, so none of them changes this.
 *
 * **It is removed from the input, before the delegated pass.** The peer writes an Explicit VR sequence
 * from its on-wire bytes, so this adapter cannot remove an element inside an item of the output
 * without re-encoding every sequence around it. The peer does re-encode every sequence it keeps, from
 * the items it walked. So the Code Meaning is taken out of a copy of the input's items (the input is
 * never mutated) and the pass encodes the sequences without it. That rests on how the peer writes a
 * kept sequence, so {@link assertNoCodeMeaning} checks the returned dataset and the re-read bytes, and
 * a Code Meaning found in either refuses the whole pass.
 *
 * A Code Meaning inside a sequence the pass then removes or empties gets no row of its own: its
 * position is not in the output, and the sequence's own row records it.
 *
 * **A sequence the reader could not look inside refuses the pass.** A sequence sent as UN of a defined
 * length is read as opaque bytes, so no Code Meaning in it can be found here, yet PS3.5 6.2.2 has a
 * reader that knows the tag read it back as a sequence. When the pass keeps one, the whole pass is
 * refused with `DEID_FORMAT_UNSUPPORTED`. One sent as UN of undefined length is read as a sequence
 * (CP-246) and its Code Meaning removed as usual.
 *
 * @packageDocumentation
 */

import { Dataset, Dictionary, Element, Item } from "@cosyte/dicom";

import { DeidError, FATAL_CODES } from "../codes.js";

/** Code Meaning, `LO`. */
const TAG_CODE_MEANING = "00080104";

/** Long Code Value, `UC`: a code of more than 16 characters, written where a Code Value cannot hold it. */
const TAG_LONG_CODE_VALUE = "00080119";

/** The two code text attributes this adapter removes, each with its keyword. */
const STRIPPED_TAGS: ReadonlyMap<string, string> = new Map([
  [TAG_CODE_MEANING, "Code Meaning"],
  [TAG_LONG_CODE_VALUE, "Long Code Value"],
]);

/** De-identification Method Code Sequence: the run's own declaration, written after the pass. */
const TAG_DEIDENTIFICATION_METHOD_CODE_SEQUENCE = "00120064";

/**
 * The warning code returned when a run removed one or more Code Meaning `(0008,0104)` values, which
 * PS3.15 Table E.1-1 does not list. Exported from `@cosyte/deid/dicom` so a caller can branch on it.
 *
 * @example
 * ```ts
 * import { CODE_MEANING_REMOVED_CODE, deidentifyDicom } from "@cosyte/deid/dicom";
 *
 * const { warnings } = deidentifyDicom(dataset);
 * warnings.some((w) => w.code === CODE_MEANING_REMOVED_CODE);
 * ```
 */
export const CODE_MEANING_REMOVED_CODE = "DICOM_CODE_MEANING_REMOVED";

/**
 * The warning code returned when a run removed one or more Long Code Value `(0008,0119)` values,
 * which PS3.15 Table E.1-1 does not list. Exported from `@cosyte/deid/dicom` so a caller can branch on
 * it.
 *
 * @example
 * ```ts
 * import { LONG_CODE_VALUE_REMOVED_CODE, deidentifyDicom } from "@cosyte/deid/dicom";
 *
 * const { warnings } = deidentifyDicom(dataset);
 * warnings.some((w) => w.code === LONG_CODE_VALUE_REMOVED_CODE);
 * ```
 */
export const LONG_CODE_VALUE_REMOVED_CODE = "DICOM_LONG_CODE_VALUE_REMOVED";

/**
 * The warning for a removed Long Code Value. A **constant**: it carries nothing read from the input.
 *
 * @internal
 */
export const LONG_CODE_VALUE_REMOVED_WARNING = Object.freeze({
  code: LONG_CODE_VALUE_REMOVED_CODE,
  message:
    "Long Code Value (0008,0119) was removed from every code sequence item the pass kept, beyond " +
    "PS3.15 Table E.1-1, which does not list it: it is unlimited text that can carry a name, a date " +
    "or a place. An item whose only code it was keeps its Coding Scheme Designator and no code",
});

/**
 * The warning for a removed Code Meaning. A **constant**: it carries nothing read from the input.
 *
 * @internal
 */
export const CODE_MEANING_REMOVED_WARNING = Object.freeze({
  code: CODE_MEANING_REMOVED_CODE,
  message:
    "Code Meaning (0008,0104) was removed from every code sequence item the pass kept, beyond PS3.15 " +
    "Table E.1-1, which does not list it: it is free text that can carry a name, a date or a place. " +
    "Each Code Value and Coding Scheme Designator was kept",
});

/** One step of a path into the dataset: a sequence's tag and the index of one of its items. */
interface Step {
  readonly tag: string;
  readonly index: number;
}

/** One attribute taken out: its tag, its keyword, and the context path of the item it was in. */
interface Stripped {
  readonly tag: string;
  readonly keyword: string;
  readonly path: readonly Step[];
}

/** The sequence-context segment the peer composes for one step: `TAG[index]`. */
function segment(step: Step): string {
  return `${step.tag}[${String(step.index)}]`;
}

/**
 * Copy one scope's elements without any Code Meaning, recording the context path of each one taken
 * out. `undefined` when the scope holds none, at any depth, so an unchanged scope is reused as it is.
 */
function stripScope(
  scope: Dataset,
  contextPath: readonly Step[],
  stripped: Stripped[],
): Map<string, Element> | undefined {
  let changed = false;
  const elements = new Map<string, Element>();
  for (const element of scope.elements()) {
    const keyword = STRIPPED_TAGS.get(element.tag);
    if (keyword !== undefined) {
      stripped.push({ tag: element.tag, keyword, path: contextPath });
      changed = true;
      continue;
    }
    const copy = stripSequence(element, contextPath, stripped);
    if (copy !== element) changed = true;
    elements.set(element.tag, copy);
  }
  return changed ? elements : undefined;
}

/**
 * Copy a sequence whose items hold a Code Meaning, with each such item copied without it. Any other
 * element comes back as it is. The copy keeps the original's bytes and length: the peer reads those
 * only to judge whether the item stream overran the sequence, and encodes the sequence from its items.
 */
function stripSequence(
  element: Element,
  contextPath: readonly Step[],
  stripped: Stripped[],
): Element {
  const items = element.items;
  if (items === undefined) return element;
  let changed = false;
  const copies = items.map((item, index) => {
    const elements = stripScope(item, [...contextPath, { tag: element.tag, index }], stripped);
    if (elements === undefined) return item;
    changed = true;
    return new Item({
      index: item.index,
      warnings: item.warnings,
      elements,
      // Stryker disable next-line ConditionalExpression: with the test always true, an absent offset is passed as undefined, which the constructor stores as absent
      ...(item.fileOffset !== undefined ? { fileOffset: item.fileOffset } : {}),
    });
  });
  if (!changed) return element;
  return new Element({
    tag: element.tag,
    vr: element.vr,
    vm: element.vm,
    length: element.length,
    rawBytes: element.rawBytes,
    byteOffset: element.byteOffset,
    littleEndian: element.littleEndian,
    items: copies,
    // Stryker disable next-line ConditionalExpression: with the test always true, an absent creator is passed as undefined, which the constructor stores as absent
    ...(element.privateCreator !== undefined ? { privateCreator: element.privateCreator } : {}),
    // Stryker disable next-line ConditionalExpression: with the test always true, an absent character set is passed as undefined, which the constructor stores as absent
    ...(element.specificCharacterSet !== undefined
      ? { specificCharacterSet: element.specificCharacterSet }
      : {}),
    // Stryker disable next-line ConditionalExpression: with the test always true, an absent flag is passed as undefined, which the constructor stores as absent
    ...(element.cp246Promoted !== undefined ? { cp246Promoted: element.cp246Promoted } : {}),
  });
}

/**
 * Copy the input without any Code Meaning or Long Code Value, at any depth, for the delegated pass to
 * work on.
 *
 * @param dataset - The caller's dataset. It is never mutated.
 * @returns The dataset to delegate (the input itself when it holds neither), and the tag and context
 *   path of every one taken out, the empty path for one at the top level.
 * @internal
 */
export function stripCodeMeaning(dataset: Dataset): {
  readonly dataset: Dataset;
  readonly stripped: readonly Stripped[];
} {
  const stripped: Stripped[] = [];
  const elements = stripScope(dataset, [], stripped);
  if (elements === undefined) return { dataset, stripped };
  return {
    dataset: new Dataset({
      warnings: dataset.warnings,
      elements,
      // Stryker disable next-line ConditionalExpression: with the test always true, an absent File Meta is passed as undefined, which the constructor stores as absent
      ...(dataset.fileMeta !== undefined ? { fileMeta: dataset.fileMeta } : {}),
    }),
    stripped,
  };
}

/** Whether the item a path names is in the dataset. */
function itemPresent(dataset: Dataset, path: readonly Step[]): boolean {
  let scope: Dataset | undefined = dataset;
  for (const step of path) scope = scope?.get(step.tag)?.items?.[step.index];
  return scope !== undefined;
}

/** The fields of a report row this module writes. */
interface RemovedRow {
  readonly tag: string;
  readonly keyword: string;
  readonly action: string;
  readonly applied: "removed";
  readonly contextPath?: readonly string[];
}

/**
 * Add a `removed` row for each Code Meaning taken out whose item is in the output, in the peer's own
 * row shape: no `contextPath` at the top level, as the peer writes it.
 *
 * @param output - The dataset the run returns.
 * @param report - The report folded into the manifest.
 * @param stripped - The path of every Code Meaning taken out of the input.
 * @returns The report with the rows added, and whether any was.
 * @internal
 */
export function recordCodeMeaningRemovals<A, R extends { readonly attributes: readonly A[] }>(
  output: Dataset,
  report: R,
  stripped: readonly Stripped[],
): {
  readonly report: R;
  readonly recorded: boolean;
  readonly recordedLongCodeValue: boolean;
} {
  const rows: RemovedRow[] = stripped
    .filter(({ path }) => itemPresent(output, path))
    .map(({ tag, keyword, path }) => ({
      tag,
      keyword,
      action: "X",
      applied: "removed",
      ...(path.length > 0 ? { contextPath: path.map(segment) } : {}),
    }));
  const recorded = rows.some((row) => row.tag === TAG_CODE_MEANING);
  const recordedLongCodeValue = rows.some((row) => row.tag === TAG_LONG_CODE_VALUE);
  if (rows.length === 0) return { report, recorded, recordedLongCodeValue };
  return {
    report: { ...report, attributes: [...report.attributes, ...(rows as unknown as A[])] },
    recorded,
    recordedLongCodeValue,
  };
}

/**
 * Whether an element is a sequence by its tag that the reader could not look inside: the dictionary
 * gives the attribute the VR `SQ`, but the value is not empty and carries no items. An empty value holds
 * no item, so it is never one: the pass leaves one where it removed or cleaned a sequence sent as UN.
 * A sequence sent as UN of a defined
 * length is read that way: PS3.5 6.2.2 says a reader that knows the tag reads its value as an Implicit
 * VR Little Endian sequence, so its items, any Code Meaning among them, reach whoever reads the
 * output, while nothing here could see or remove them.
 */
function isOpaqueSequence(element: Element): boolean {
  return (
    element.items === undefined &&
    element.length !== 0 &&
    Dictionary.lookup(element.tag)?.vr.includes("SQ") === true
  );
}

/**
 * The tag of the first element in a scope, at any depth, that holds or may hold a Code Meaning: a
 * Code Meaning itself, or a sequence that could not be read into items.
 */
function findCodeMeaning(elements: readonly Element[]): string | undefined {
  for (const element of elements) {
    if (STRIPPED_TAGS.has(element.tag) || isOpaqueSequence(element)) return element.tag;
    for (const item of element.items ?? []) {
      const found = findCodeMeaning(item.elements());
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

/**
 * Refuse a dataset that holds a Code Meaning, or a sequence it cannot look inside, anywhere but in
 * the run's own De-identification Method Code Sequence `(0012,0064)`, whose terms are the published
 * CID 7050 text.
 *
 * @param dataset - The dataset the run returns, or the one read back from its bytes.
 * @throws {@link DeidError} `DEID_OUTPUT_INVALID`, naming no value, when a Code Meaning is found.
 * @throws {@link DeidError} `DEID_FORMAT_UNSUPPORTED` when a sequence the pass kept could not be read
 *   into items (one sent as UN of a defined length), naming its tag, which the dictionary matched.
 * @internal
 */
export function assertNoCodeMeaning(dataset: Dataset): void {
  const found = findCodeMeaning(
    dataset
      .elements()
      .filter((element) => element.tag !== TAG_DEIDENTIFICATION_METHOD_CODE_SEQUENCE),
  );
  if (found === TAG_CODE_MEANING || found === TAG_LONG_CODE_VALUE) {
    throw new DeidError(
      FATAL_CODES.DEID_OUTPUT_INVALID,
      "a Code Meaning (0008,0104) or Long Code Value (0008,0119) was found in this run's output " +
        "after the pass removed every one it kept; no de-identified dataset or bytes are returned " +
        "for output that still holds that free text",
    );
  }
  if (found !== undefined) {
    const tag = found.toLowerCase();
    throw new DeidError(
      FATAL_CODES.DEID_FORMAT_UNSUPPORTED,
      `the sequence (${tag.slice(0, 4)},${tag.slice(4, 8)}) was kept but could not be read into ` +
        "items (a sequence sent as UN of a defined length), so a Code Meaning or other free text in " +
        "it could not be removed; nothing was de-identified",
    );
  }
}
