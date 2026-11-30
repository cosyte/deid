/**
 * **DICOM: Long Code Value `(0008,0119)` is unlimited text, and the pass removes it.**
 *
 * Long Code Value is a `UC`, written in place of a Code Value when a code is longer than 16
 * characters. It has no length limit, so a person or a system can put a name, a date or a place in
 * it. PS3.15 Table E.1-1 has no row for it, so the delegated pass kept it in every code sequence it
 * keeps. This adapter now removes it the same way it removes Code Meaning: from a copy of the input,
 * at any depth, with a `removed` row for each one whose item is in the output, a warning, and a check
 * of the dataset and the bytes read back that refuses the run if one is left.
 *
 * Every value is plainly fake and built in memory.
 */

import { Buffer } from "node:buffer";

import { serializeDicom, type parseDicom } from "@cosyte/dicom";
import { describe, expect, it } from "vitest";

import { DeidError, defineDeidPolicy, FATAL_CODES } from "../../src/index.js";
import {
  CODE_MEANING_REMOVED_CODE,
  deidentifyDicom,
  deidentifyDicomBuffer,
  LONG_CODE_VALUE_REMOVED_CODE,
} from "../../src/dicom/index.js";
import { assertNoCodeMeaning, stripCodeMeaning } from "../../src/dicom/code-meaning.js";
import type { BuildDicomOptions, BuildDicomSqElement } from "../_helpers/dicom/build-dicom.js";
import { buildPhiDataset, latin1Text, pad } from "../_helpers/dicom/fixtures.js";

/** Plainly fake text typed into Long Code Value: a name, a date and a place. */
const PLANTED = {
  procedure: "ZZSYNTH LONG CODE FOR ZZSENTINELNAME 19000101",
  modifier: "ZZSYNTH LONG MODIFIER AT ZZ SENTINEL INSTITUTION",
  requested: "ZZSYNTH LONG REQUESTED ZZ-SENTINEL-MRN-0001",
} as const;

/** A plainly fake coding scheme no registry holds. */
const SCHEME = "99ZZSYN";

type Item = BuildDicomSqElement["items"][number];

/** One fake code item holding a Long Code Value in place of a Code Value, then any extras. */
function longCodeItem(text: string, extra: Item["elements"] = []): Item {
  return {
    elements: [
      { tag: "00080102", vr: "SH", value: pad(SCHEME) }, // Coding Scheme Designator
      { tag: "00080119", vr: "UC", value: pad(text) }, // Long Code Value
      ...extra,
    ],
  };
}

/** Code sequences the profile keeps, with a Long Code Value two levels deep. */
const SEQUENCES: NonNullable<BuildDicomOptions["elements"]> = [
  { tag: "00081032", items: [longCodeItem(PLANTED.procedure)] }, // Procedure Code Sequence
  {
    tag: "00082218", // Anatomic Region Sequence
    items: [
      {
        elements: [
          { tag: "00080100", vr: "SH", value: pad("ZZANAT01") },
          { tag: "00080102", vr: "SH", value: pad(SCHEME) },
          { tag: "00082220", items: [longCodeItem(PLANTED.modifier)] }, // modifier, nested
        ],
      },
    ],
  },
  { tag: "00321064", items: [longCodeItem(PLANTED.requested)] }, // Requested Procedure Code Sequence
];

/** The shared fixture plus the sequences above. */
function dataset(): ReturnType<typeof parseDicom> {
  return buildPhiDataset({ extra: SEQUENCES });
}

/** Capture what a call throws. */
function thrownBy(call: () => unknown): unknown {
  try {
    call();
  } catch (err) {
    return err;
  }
  return undefined;
}

const RESEARCH = defineDeidPolicy({ name: "synthetic-long-code-value-research" });

describe("Long Code Value is removed from every code sequence the pass keeps", () => {
  it.each([
    ["the default policy", {}],
    ["safe-harbor", { policy: "safe-harbor" as const }],
    ["a policy that does not claim the label", { policy: RESEARCH }],
  ])("under %s, no planted text reaches the dataset or the bytes", (_name, options) => {
    const result = deidentifyDicom(dataset(), options);
    const text = latin1Text(serializeDicom(result.dataset, { normalize: true }));
    for (const planted of Object.values(PLANTED)) expect(text).not.toContain(planted);
    // The coding scheme beside it stays.
    expect(result.dataset.get("00081032")?.items?.[0]?.has("00080102")).toBe(true);
    expect(result.dataset.get("00081032")?.items?.[0]?.has("00080119")).toBe(false);
  });

  it("records one removed row per Long Code Value, at its own position, with no value", () => {
    const { manifest } = deidentifyDicom(dataset());
    const loci = manifest
      .map((entry) => entry.locus)
      .filter((locus) => locus.includes("(0008,0119)"));
    expect(loci).toEqual([
      "00081032[0]/(0008,0119) Long Code Value",
      "00082218[0]/00082220[0]/(0008,0119) Long Code Value",
      "00321064[0]/(0008,0119) Long Code Value",
    ]);
    const rows = manifest.filter((entry) => entry.locus.includes("(0008,0119)"));
    expect(rows.every((row) => row.disposition === "removed")).toBe(true);
    const serialized = JSON.stringify(manifest);
    for (const planted of Object.values(PLANTED)) expect(serialized).not.toContain(planted);
  });

  it("names a Long Code Value removal only, not a Code Meaning one, when only it was removed", () => {
    const codes = deidentifyDicom(dataset()).warnings.map((w) => w.code);
    expect(codes).toContain(LONG_CODE_VALUE_REMOVED_CODE);
    expect(codes).not.toContain(CODE_MEANING_REMOVED_CODE);
  });

  it("returns the warning, and only when one was removed", () => {
    expect(deidentifyDicom(dataset()).warnings.map((w) => w.code)).toContain(
      LONG_CODE_VALUE_REMOVED_CODE,
    );
    expect(LONG_CODE_VALUE_REMOVED_CODE).toBe("DICOM_LONG_CODE_VALUE_REMOVED");
    expect(deidentifyDicom(buildPhiDataset()).warnings.map((w) => w.code)).not.toContain(
      LONG_CODE_VALUE_REMOVED_CODE,
    );
    const warning = deidentifyDicom(dataset()).warnings.find(
      (w) => w.code === LONG_CODE_VALUE_REMOVED_CODE,
    );
    for (const planted of Object.values(PLANTED)) expect(warning?.message).not.toContain(planted);
  });

  it("removes it from the bytes entry point too", () => {
    const bytes = serializeDicom(dataset());
    const { bytes: out } = deidentifyDicomBuffer(Buffer.from(bytes));
    const text = latin1Text(out);
    for (const planted of Object.values(PLANTED)) expect(text).not.toContain(planted);
  });

  it("strips it from a copy, never from the caller's dataset", () => {
    const input = dataset();
    const { stripped } = stripCodeMeaning(input);
    expect(stripped.filter((s) => s.tag === "00080119")).toHaveLength(3);
    expect(input.get("00081032")?.items?.[0]?.has("00080119")).toBe(true);
  });

  it("refuses output that still holds one, naming no value", () => {
    const err = thrownBy(() => {
      assertNoCodeMeaning(dataset());
    });
    expect(err).toBeInstanceOf(DeidError);
    expect((err as DeidError).code).toBe(FATAL_CODES.DEID_OUTPUT_INVALID);
    for (const planted of Object.values(PLANTED)) {
      expect((err as DeidError).message).not.toContain(planted);
    }
  });
});
