/**
 * **DICOM: the tags this adapter takes from the delegated report are sender-controlled.** A removed
 * private tag and each `TAG` half of a sequence-context segment are read off the wire by `@cosyte/dicom`
 * with no table behind them, and a dataset a caller builds by hand can carry any string as a tag. Each
 * one is held to the shape the peer composes before it reaches a manifest locus, a residual locus or a
 * refusal message; anything else reads `<withheld>`, in the manifest with the position of the report
 * entry it came from.
 *
 * The planted text is the synthetic name `ZZDOE^ZZJANE`, declared in `scripts/phi-allow-list.txt`.
 * Every input is built in memory.
 */

import { Dataset, Element, parseDicom } from "@cosyte/dicom";
import { describe, expect, it } from "vitest";

import { DeidError, FATAL_CODES } from "../../src/index.js";
import { WITHHELD_LOCUS_TOKEN } from "../../src/derived-token.js";
import {
  deriveUnexaminedResiduals,
  foldReport,
  type EnumerableDataset,
  type FoldableReport,
} from "../../src/dicom/fold.js";
import { deidentifyDicom, deidentifyDicomBuffer } from "../../src/dicom/index.js";
import { buildDicom } from "../_helpers/dicom/build-dicom.js";
import { pad, TS_EXPLICIT_LE } from "../_helpers/dicom/fixtures.js";

/** The planted text: a name, so a leak of any part of it is plain to see. */
const PLANTED = "ZZDOE^ZZJANE";

const W = WITHHELD_LOCUS_TOKEN;

/** Fails when any part of the planted name appears anywhere in `value`. */
function expectNoPlanted(value: unknown): void {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  expect(text).not.toContain("ZZDOE");
  expect(text).not.toContain("ZZJANE");
}

function report(overrides: Partial<FoldableReport>): FoldableReport {
  return { attributes: [], removedPrivateTags: [], warnings: [], retained: [], ...overrides };
}

function loci(manifest: readonly { readonly locus: string }[]): string[] {
  return manifest.map((entry) => entry.locus);
}

/** A private `LO` element carrying a synthetic value, re-tagged as a hand-built dataset can. */
function privateElement(tag: string): Element {
  const parsed = parseDicom(
    buildDicom({
      transferSyntax: TS_EXPLICIT_LE,
      elements: [{ tag: "00091001", vr: "LO", value: pad("ZZPRIVATEVALUE") }],
    }),
  ).get("00091001");
  if (parsed === undefined) throw new Error("fixture has no (0009,1001)");
  // Through the constructor, which keeps the value bytes a spread copy would lose.
  return new Element({
    tag,
    vr: parsed.vr,
    vm: parsed.vm,
    length: parsed.length,
    rawBytes: parsed.rawBytes,
    byteOffset: parsed.byteOffset,
    littleEndian: parsed.littleEndian,
  });
}

function datasetOf(...elements: Element[]): Dataset {
  return new Dataset({
    warnings: [],
    elements: new Map(elements.map((el) => [el.tag, el])),
    fileMeta: { transferSyntaxUID: TS_EXPLICIT_LE },
  });
}

/** A Patient's Name row of the report, inside whatever context path the case gives it. */
function nameRow(contextPath?: readonly string[]): FoldableReport["attributes"][number] {
  return {
    tag: "00100010",
    keyword: "Patient's Name",
    action: "Z",
    applied: "emptied",
    ...(contextPath === undefined ? {} : { contextPath }),
  };
}

describe("DICOM removed private tags", () => {
  it("withholds a private tag that carries text, end to end, and the text reaches nothing", () => {
    // The peer treats the element as private (its group reads odd) and reports the tag as given.
    const result = deidentifyDicom(datasetOf(privateElement(`0009${PLANTED}`)));
    expect(loci(result.manifest)).toEqual([`${W}[0] PrivateTag`]);
    expectNoPlanted(result.manifest);
    expectNoPlanted(result.unexaminedResiduals);
    expectNoPlanted(result.warnings);
    expectNoPlanted(result.dataset.elements().map((el) => el.tag));
  });

  it("prints a real private tag unchanged, end to end", () => {
    const { manifest } = deidentifyDicomBuffer(
      buildDicom({
        transferSyntax: TS_EXPLICIT_LE,
        elements: [{ tag: "00091001", vr: "LO", value: pad("ZZPRIVATEVALUE") }],
      }),
    );
    expect(loci(manifest)).toEqual(["(0009,1001) PrivateTag"]);
  });

  it.each([
    ["an odd group in upper case", "0029100F", "(0029,100f) PrivateTag"],
    ["an odd group in lower case", "0029100f", "(0029,100f) PrivateTag"],
    ["an odd group ending in B", "00EB0010", "(00eb,0010) PrivateTag"],
    ["the highest group", "FFFF0010", "(ffff,0010) PrivateTag"],
  ])("prints %s unchanged", (_label, tag, locus) => {
    expect(loci(foldReport(report({ removedPrivateTags: [tag] })))).toEqual([locus]);
  });

  it.each([
    ["the planted name", PLANTED],
    ["an odd group followed by the name", `0009${PLANTED}`],
    ["seven hex digits", "0009100"],
    ["nine hex digits", "000910010"],
    ["a leading letter", "Z0091001"],
    ["a trailing letter", "0009100Z"],
    ["an even group", "00100010"],
    ["the empty string", ""],
  ])("withholds %s", (_label, tag) => {
    const manifest = foldReport(report({ removedPrivateTags: [tag] }));
    expect(loci(manifest)).toEqual([`${W}[0] PrivateTag`]);
    expectNoPlanted(manifest);
  });

  it("keeps two withheld private tags on two rows, each at its own position", () => {
    const manifest = foldReport(
      report({ removedPrivateTags: ["00091001", `0009${PLANTED}`, `0011${PLANTED}`] }),
    );
    expect(loci(manifest)).toEqual([
      "(0009,1001) PrivateTag",
      `${W}[1] PrivateTag`,
      `${W}[2] PrivateTag`,
    ]);
    expect(manifest.map((entry) => entry.count)).toEqual([1, 1, 1]);
  });
});

describe("DICOM sequence-context paths", () => {
  it.each([
    ["one segment", ["00081110[0]"], "00081110[0]/(0010,0010) Patient's Name"],
    [
      "two segments, a multi-digit index and lower-case hex",
      ["0040a730[12]", "00081110[0]"],
      "0040a730[12]/00081110[0]/(0010,0010) Patient's Name",
    ],
    [
      "the largest index an array has",
      ["00081110[4294967294]"],
      "00081110[4294967294]/(0010,0010) Patient's Name",
    ],
  ])("prints %s unchanged", (_label, contextPath, locus) => {
    expect(loci(foldReport(report({ attributes: [nameRow(contextPath)] })))).toEqual([locus]);
  });

  it.each([
    ["the planted name as the tag half", `${PLANTED}[0]`],
    ["the planted name as the whole segment", PLANTED],
    ["the planted name after a real segment", `00081110[0]${PLANTED}`],
    ["the planted name before a real segment", `${PLANTED}00081110[0]`],
    ["a tag of seven hex digits", "0008111[0]"],
    ["a tag of nine hex digits", "000811100[0]"],
    ["no index", "00081110"],
    ["an empty index", "00081110[]"],
    ["an index with a leading zero", "00081110[01]"],
    ["an index of eleven digits", "00081110[12345678901]"],
    ["an index that is not decimal", "00081110[1A]"],
    ["an index that carries the name", `00081110[${PLANTED}]`],
    ["the empty string", ""],
  ])("withholds %s, with the position of its row", (_label, segment) => {
    const manifest = foldReport(
      report({ attributes: [nameRow(["00081110[0]"]), nameRow([segment])] }),
    );
    expect(loci(manifest)).toEqual([
      "00081110[0]/(0010,0010) Patient's Name",
      `${W}[1]/(0010,0010) Patient's Name`,
    ]);
    expectNoPlanted(manifest);
  });

  it("withholds only the segment that fails, and keeps the rest of the path", () => {
    const manifest = foldReport(
      report({ attributes: [nameRow(["00081110[0]", `${PLANTED}[3]`, "0040A730[2]"])] }),
    );
    expect(loci(manifest)).toEqual([`00081110[0]/${W}[0]/0040A730[2]/(0010,0010) Patient's Name`]);
  });

  it("keeps two rows under withheld segments apart, kept rows included", () => {
    const manifest = foldReport(
      report({
        attributes: [
          nameRow([`${PLANTED}[0]`]),
          nameRow([`ZZJANE[0]`]),
          { ...nameRow([`${PLANTED}[0]`]), action: "K", applied: "kept" },
        ],
      }),
    );
    expect(loci(manifest)).toEqual([
      `${W}[0]/(0010,0010) Patient's Name`,
      `${W}[1]/(0010,0010) Patient's Name`,
      `${W}[2]/(0010,0010) Patient's Name`,
    ]);
    expect(manifest.map((entry) => entry.disposition)).toEqual(["removed", "removed", "retained"]);
    expectNoPlanted(manifest);
  });
});

describe("DICOM attribute tags", () => {
  it("withholds an attribute tag that is not eight hex digits, with the position of its row", () => {
    const manifest = foldReport(
      report({ attributes: [nameRow(), { ...nameRow(), tag: PLANTED }] }),
    );
    expect(loci(manifest)).toEqual(["(0010,0010) Patient's Name", `${W}[1] Patient's Name`]);
    expectNoPlanted(manifest);
  });
});

describe("DICOM residual positions and refusals over a hand-built tag", () => {
  /** A value-bearing element as the residual walk reads it. */
  function walked(tag: string, items?: readonly EnumerableDataset[]) {
    return {
      tag,
      vr: items === undefined ? "LO" : "SQ",
      length: items === undefined ? 4 : 0,
      rawBytes: { length: items === undefined ? 4 : 0 },
      ...(items === undefined ? {} : { items }),
    };
  }

  const dataset = (...elements: ReturnType<typeof walked>[]): EnumerableDataset => ({
    elements: () => elements,
  });

  it("records a residual at a tag that is not eight hex digits as withheld", () => {
    const residuals = deriveUnexaminedResiduals(dataset(walked(PLANTED)), report({}));
    expect(residuals).toEqual([expect.objectContaining({ locus: W, locusWithheld: true })]);
    expectNoPlanted(residuals);
  });

  it("withholds the tag in the context path of a residual inside a sequence", () => {
    const residuals = deriveUnexaminedResiduals(
      dataset(walked(PLANTED, [dataset(walked("00080060"))])),
      report({}),
    );
    expect(residuals.map((r) => r.locus)).toEqual([`${W}[0]/(0008,0060)`]);
    expectNoPlanted(residuals);
  });

  it("withholds the tag in a refusal message for an item that will not list its elements", () => {
    const unlistable: EnumerableDataset = {
      elements(): never {
        throw new Error("the item will not list");
      },
    };
    let thrown: unknown;
    try {
      deriveUnexaminedResiduals(dataset(walked(PLANTED, [unlistable])), report({}));
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(DeidError);
    const err = thrown as DeidError;
    expect(err.code).toBe(FATAL_CODES.DEID_POSITIONS_UNENUMERABLE);
    expect(err.message).toContain(`the structure at ${W}[0] could not`);
    expectNoPlanted(err.message);
  });

  it("prints a real tag in a residual locus unchanged", () => {
    const residuals = deriveUnexaminedResiduals(
      dataset(walked("00283010", [dataset(walked("00204000"))])),
      report({}),
    );
    expect(residuals.map((r) => r.locus)).toEqual(["(0028,3010)[0]/(0020,4000)"]);
  });
});
