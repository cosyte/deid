/**
 * **DICOM: Code Meaning `(0008,0104)` is free text, and the pass removes it.**
 *
 * Code Meaning is an `LO` a person types or a system copies from a local code list, so it can carry a
 * name, a date or a place. PS3.15 Table E.1-1 has no row for it, and none for Procedure Code Sequence
 * `(0008,1032)`, Requested Procedure Code Sequence `(0032,1064)` or Anatomic Region Sequence
 * `(0008,2218)`, so the delegated Annex E pass keeps those sequences and walks their items, and a Code
 * Meaning inside them used to reach the output. The table is the minimum the profile requires, and its
 * notes leave the rest of the identifying information to the de-identifier, so this adapter removes
 * every Code Meaning the pass keeps, at any depth, and records each removal. The Code Value and the
 * Coding Scheme Designator, which carry the clinical meaning, stay.
 *
 * Every value is plainly fake and built in memory.
 */

import { Buffer } from "node:buffer";

import { Dataset, Element, parseDicom, serializeDicom } from "@cosyte/dicom";
import { describe, expect, it } from "vitest";

import {
  DeidError,
  DEID_DISPOSITION_CODES,
  defineDeidPolicy,
  FATAL_CODES,
} from "../../src/index.js";
import { deidentifyDicom, deidentifyDicomBuffer } from "../../src/dicom/index.js";
import {
  assertNoCodeMeaning,
  CODE_MEANING_REMOVED_CODE,
  recordCodeMeaningRemovals,
  stripCodeMeaning,
} from "../../src/dicom/code-meaning.js";
import type { BuildDicomOptions, BuildDicomSqElement } from "../_helpers/dicom/build-dicom.js";
import { buildDicom } from "../_helpers/dicom/build-dicom.js";
import {
  buildPhiDataset,
  latin1Text,
  pad,
  TS_EXPLICIT_LE,
  UID,
} from "../_helpers/dicom/fixtures.js";

/** Plainly fake text typed into Code Meaning: a name, a date and a place, as a technologist might. */
const PLANTED = {
  procedure: "ZZSYNTH CT CHEST FOR ZZSENTINELNAME 19000101",
  requested: "ZZSYNTH REQUESTED BY ZZSENTINELREF",
  anatomic: "ZZSYNTH CHEST AT ZZ SENTINEL INSTITUTION",
  modifier: "ZZSYNTH LEFT SIDE ZZ-SENTINEL-MRN-0001",
  reason: "ZZSYNTH REASON ZZ-SENTINEL-OTHER-9",
  requestAttributes: "ZZSYNTH REQUEST ATTRIBUTES ZZSENTINELREF",
  stray: "ZZSYNTH STRAY MEANING",
} as const;

/** Plainly fake codes, in a private coding scheme no registry holds. */
const CODE = {
  procedure: "ZZPROC01",
  requested: "ZZREQ01",
  anatomic: "ZZANAT01",
  modifier: "ZZMOD01",
  reason: "ZZRSN01",
  scheme: "99ZZSYN",
} as const;

type ItemElements = BuildDicomSqElement["items"][number]["elements"];

/** One fake code item: Code Value, Coding Scheme Designator and Code Meaning, then any extras. */
function codeItem(
  code: string,
  meaning: string,
  extra: ItemElements = [],
): BuildDicomSqElement["items"][number] {
  return {
    elements: [
      { tag: "00080100", vr: "SH", value: pad(code) }, // Code Value
      { tag: "00080102", vr: "SH", value: pad(CODE.scheme) }, // Coding Scheme Designator
      { tag: "00080104", vr: "LO", value: pad(meaning) }, // Code Meaning
      ...extra,
    ],
  };
}

/** The code sequences the profile keeps, the modifier two levels deep, plus one it removes. */
const CODE_SEQUENCES: NonNullable<BuildDicomOptions["elements"]> = [
  { tag: "00081032", items: [codeItem(CODE.procedure, PLANTED.procedure)] }, // Procedure Code Sequence
  {
    tag: "00082218", // Anatomic Region Sequence
    items: [
      codeItem(CODE.anatomic, PLANTED.anatomic, [
        // Anatomic Region Modifier Sequence, inside the region's item.
        { tag: "00082220", items: [codeItem(CODE.modifier, PLANTED.modifier)] },
      ]),
    ],
  },
  { tag: "00321064", items: [codeItem(CODE.requested, PLANTED.requested)] }, // Requested Procedure Code Sequence
  {
    tag: "00400275", // Request Attributes Sequence, which the profile removes, two levels above a Code Meaning
    items: [
      {
        elements: [
          { tag: "00321064", items: [codeItem(CODE.requested, PLANTED.requestAttributes)] },
        ],
      },
    ],
  },
  { tag: "0040100A", items: [codeItem(CODE.reason, PLANTED.reason)] }, // Reason for Requested Procedure Code Sequence
];

/** The shared fixture plus the code sequences above. */
function codedDataset(): ReturnType<typeof parseDicom> {
  return buildPhiDataset({ extra: CODE_SEQUENCES });
}

/** Run the pass and return the result with its serialized output as latin1 text. */
function run(
  dataset: ReturnType<typeof parseDicom>,
  options: Parameters<typeof deidentifyDicom>[1] = {},
): ReturnType<typeof deidentifyDicom> & { readonly text: string } {
  const result = deidentifyDicom(dataset, options);
  return { ...result, text: latin1Text(serializeDicom(result.dataset, { normalize: true })) };
}

/** Every Code Meaning locus outside the run's own De-identification Method Code Sequence. */
function codeMeaningLoci(loci: readonly string[]): string[] {
  return loci.filter((locus) => locus.includes("(0008,0104)") && !locus.startsWith("(0012,0064)"));
}

/** Capture what a call throws, so a test can assert on the typed refusal. */
function thrownBy(call: () => unknown): unknown {
  try {
    call();
  } catch (err) {
    return err;
  }
  return undefined;
}

const RESEARCH = defineDeidPolicy({ name: "synthetic-code-meaning-research" });

describe("Code Meaning text is removed from every code sequence the pass keeps", () => {
  it.each([
    ["the default policy", {}],
    ["the safe-harbor policy named", { policy: "safe-harbor" as const }],
    [
      "a policy that names Clean Descriptors",
      { policy: RESEARCH, annexEOptions: ["CleanDescriptors"] },
    ],
    [
      "a policy that names every offered option",
      {
        policy: RESEARCH,
        annexEOptions: ["CleanDescriptors", "RetainPatientCharacteristics", "RetainDeviceIdentity"],
      },
    ],
  ] as const)("no planted Code Meaning reaches the output under %s", (_label, options) => {
    const { text } = run(codedDataset(), options);
    for (const planted of Object.values(PLANTED)) expect(text).not.toContain(planted);
  });

  it("keeps each kept sequence, its items, its Code Value and its Coding Scheme Designator", () => {
    const { dataset, text } = run(codedDataset());
    for (const tag of ["00081032", "00082218", "00321064"]) {
      const items = dataset.get(tag)?.items ?? [];
      expect(items).toHaveLength(1);
      expect(items[0]?.has("00080100")).toBe(true);
      expect(items[0]?.has("00080102")).toBe(true);
      expect(items[0]?.has("00080104")).toBe(false);
    }
    const modifier = dataset.get("00082218")?.items?.[0]?.get("00082220")?.items?.[0];
    expect(modifier?.has("00080100")).toBe(true);
    expect(modifier?.has("00080104")).toBe(false);
    for (const code of [CODE.procedure, CODE.anatomic, CODE.modifier, CODE.requested]) {
      expect(text).toContain(code);
    }
    expect(text).toContain(CODE.scheme);
  });

  it("still removes a code sequence the profile removes, with its codes", () => {
    const { dataset, text } = run(codedDataset());
    expect(dataset.has("0040100A")).toBe(false);
    expect(text).not.toContain(CODE.reason);
  });

  it("records each removal as its own row, and none is left as an unexamined residual", () => {
    const { manifest, unexaminedResiduals } = run(codedDataset());
    const rows = manifest.filter((entry) => entry.locus.includes("(0008,0104)"));
    expect(rows.map((entry) => entry.locus).sort()).toEqual(
      [
        "00081032[0]/(0008,0104) Code Meaning",
        "00082218[0]/(0008,0104) Code Meaning",
        "00082218[0]/00082220[0]/(0008,0104) Code Meaning",
        "00321064[0]/(0008,0104) Code Meaning",
      ].sort(),
    );
    for (const row of rows) {
      expect(row.disposition).toBe("removed");
      expect(row.code).toBe(DEID_DISPOSITION_CODES.DEID_CATEGORY_REMOVED);
    }
    expect(codeMeaningLoci(unexaminedResiduals.map((residual) => residual.locus))).toEqual([]);
  });

  it("names the removal in a warning that carries no value", () => {
    const { warnings } = run(codedDataset());
    const warning = warnings.find((w) => w.code === CODE_MEANING_REMOVED_CODE);
    expect(warning).toBeDefined();
    for (const planted of Object.values(PLANTED)) expect(warning?.message).not.toContain(planted);
  });

  it("raises no warning and adds no row for a file that carries no Code Meaning", () => {
    const { warnings, manifest } = run(buildPhiDataset());
    expect(warnings.some((w) => w.code === CODE_MEANING_REMOVED_CODE)).toBe(false);
    expect(manifest.some((entry) => entry.locus.includes("(0008,0104)"))).toBe(false);
  });

  it("adds no row for a Code Meaning inside a sequence the profile removed, at any depth", () => {
    const { manifest, dataset } = run(codedDataset());
    expect(dataset.has("00400275")).toBe(false);
    expect(manifest.some((entry) => entry.locus.startsWith("0040100A["))).toBe(false);
    expect(manifest.some((entry) => entry.locus.startsWith("00400275["))).toBe(false);
  });

  it("removes a Code Meaning written at the top level of the dataset", () => {
    const dataset = buildPhiDataset({
      extra: [{ tag: "00080104", vr: "LO", value: pad(PLANTED.stray) }],
    });
    const { dataset: out, text, manifest } = run(dataset);
    expect(out.has("00080104")).toBe(false);
    expect(text).not.toContain(PLANTED.stray);
    expect(manifest.map((entry) => entry.locus)).toContain("(0008,0104) Code Meaning");
  });

  it("leaves the input dataset untouched", () => {
    const dataset = codedDataset();
    const before = latin1Text(serializeDicom(dataset, { normalize: true }));
    run(dataset);
    expect(latin1Text(serializeDicom(dataset, { normalize: true }))).toBe(before);
    expect(dataset.get("00081032")?.items?.[0]?.has("00080104")).toBe(true);
  });

  it("removes it from the bytes the buffer entry point returns", () => {
    const bytes = serializeDicom(codedDataset(), { normalize: true });
    const result = deidentifyDicomBuffer(bytes);
    const text = latin1Text(result.bytes);
    for (const planted of Object.values(PLANTED)) expect(text).not.toContain(planted);
    expect(text).toContain(CODE.procedure);
    expect(parseDicom(result.bytes).get("00081032")?.items?.[0]?.has("00080104")).toBe(false);
  });

  it.each([
    ["Implicit VR Little Endian", "1.2.840.10008.1.2"],
    ["Explicit VR Big Endian", "1.2.840.10008.1.2.2"],
    ["Explicit VR Little Endian", TS_EXPLICIT_LE],
  ])("removes it under %s", (_label, transferSyntax) => {
    const bytes = buildDicom({
      transferSyntax,
      mediaStorageSOPInstanceUID: UID.sop,
      elements: [
        { tag: "00080016", vr: "UI", value: pad("1.2.840.10008.5.1.4.1.1.2") },
        { tag: "00080018", vr: "UI", value: pad(UID.sop) },
        ...CODE_SEQUENCES,
      ],
    });
    const result = deidentifyDicomBuffer(bytes);
    const text = latin1Text(result.bytes);
    for (const planted of Object.values(PLANTED)) expect(text).not.toContain(planted);
    const reread = parseDicom(result.bytes);
    expect(reread.get("00081032")?.items?.[0]?.has("00080100")).toBe(true);
    expect(reread.get("00081032")?.items?.[0]?.has("00080104")).toBe(false);
    expect(reread.get("00082218")?.items?.[0]?.get("00082220")?.items?.[0]?.has("00080104")).toBe(
      false,
    );
  });
});

describe("assertNoCodeMeaning", () => {
  it("passes a dataset whose only Code Meaning is in the run's own declaration", () => {
    const { dataset } = run(codedDataset());
    expect(() => {
      assertNoCodeMeaning(dataset);
    }).not.toThrow();
  });

  it.each([
    ["at the top level", [{ tag: "00080104", vr: "LO", value: pad(PLANTED.stray) }]],
    [
      "inside a sequence item",
      [{ tag: "00081032", items: [codeItem(CODE.procedure, PLANTED.procedure)] }],
    ],
    [
      "two levels deep, under an item that holds none",
      [
        {
          tag: "00082218",
          items: [
            {
              elements: [
                { tag: "00080100", vr: "SH", value: pad(CODE.anatomic) },
                { tag: "00082220", items: [codeItem(CODE.modifier, PLANTED.modifier)] },
              ],
            },
          ],
        },
      ],
    ],
  ] as const)("refuses a Code Meaning %s, naming no value", (_label, extra) => {
    const err = thrownBy(() => {
      assertNoCodeMeaning(buildPhiDataset({ extra: [...extra] }));
    });
    expect(err).toBeInstanceOf(DeidError);
    expect((err as DeidError).code).toBe(FATAL_CODES.DEID_OUTPUT_INVALID);
    for (const planted of Object.values(PLANTED)) {
      expect((err as DeidError).message).not.toContain(planted);
    }
  });

  it("does not read inside an element that holds no items", () => {
    const dataset = buildPhiDataset({
      extra: [{ tag: "00081030", vr: "LO", value: Buffer.from("ZZSYNTH STUDY ") }],
    });
    expect(() => {
      assertNoCodeMeaning(dataset);
    }).not.toThrow();
  });
});

/** One element in Implicit VR Little Endian: tag, 4-byte length, value. */
function implicitElement(tag: string, value: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt16LE(parseInt(tag.slice(0, 4), 16), 0);
  header.writeUInt16LE(parseInt(tag.slice(4, 8), 16), 2);
  header.writeUInt32LE(value.length, 4);
  return Buffer.concat([header, value]);
}

/**
 * A Procedure Code Sequence sent as UN of undefined length, its item in Implicit VR Little Endian, as
 * CP-246 allows: the reader promotes it to SQ.
 */
function cp246Dataset(leading: NonNullable<BuildDicomOptions["elements"]> = []): Dataset {
  const body = Buffer.concat([
    implicitElement("00080100", pad(CODE.procedure)),
    implicitElement("00080102", pad(CODE.scheme)),
    implicitElement("00080104", pad(PLANTED.procedure)),
  ]);
  const item = Buffer.concat([Buffer.from([0xfe, 0xff, 0x00, 0xe0]), Buffer.alloc(4), body]);
  item.writeUInt32LE(body.length, 4);
  // Built with one empty item, which is then replaced by the Implicit VR item bytes.
  const shell = buildDicom({
    transferSyntax: TS_EXPLICIT_LE,
    mediaStorageSOPInstanceUID: UID.sop,
    elements: [
      ...leading,
      { tag: "00080018", vr: "UI", value: pad(UID.sop) },
      { tag: "00081032", undefinedLength: true, explicitVr: "UN", items: [{ elements: [] }] },
    ],
  });
  const empty = Buffer.from([0xfe, 0xff, 0x00, 0xe0, 0, 0, 0, 0]);
  const at = shell.indexOf(empty);
  return parseDicom(
    Buffer.concat([shell.subarray(0, at), item, shell.subarray(at + empty.length)]),
  );
}

describe("the sequence encodings and element kinds a Code Meaning can sit in", () => {
  it("removes it from a sequence sent as UN of undefined length and read as SQ (CP-246)", () => {
    const input = cp246Dataset();
    expect(input.get("00081032")?.cp246Promoted).toBe(true);
    expect(stripCodeMeaning(input).dataset.get("00081032")?.cp246Promoted).toBe(true);

    const { text, manifest, dataset } = run(input);
    expect(text).not.toContain(PLANTED.procedure);
    expect(dataset.get("00081032")?.items?.[0]?.has("00080100")).toBe(true);
    expect(manifest.map((entry) => entry.locus)).toContain("00081032[0]/(0008,0104) Code Meaning");
  });

  it("removes it from a Deflated file, whose items have no file offset", () => {
    const bytes = buildDicom({
      transferSyntax: "1.2.840.10008.1.2.1.99",
      mediaStorageSOPInstanceUID: UID.sop,
      elements: [{ tag: "00080018", vr: "UI", value: pad(UID.sop) }, ...CODE_SEQUENCES],
    });
    expect(parseDicom(bytes).get("00081032")?.items?.[0]?.fileOffset).toBeUndefined();
    const result = deidentifyDicomBuffer(bytes);
    const reread = parseDicom(result.bytes);
    expect(reread.get("00081032")?.items?.[0]?.has("00080100")).toBe(true);
    expect(reread.get("00081032")?.items?.[0]?.has("00080104")).toBe(false);
  });

  it("keeps a character set a hand-built sequence carries", () => {
    // The reader sets no character set on a sequence, but a caller building one by hand may.
    const parsed = codedDataset();
    const sequence = parsed.get("00081032");
    const elements = new Map(parsed.elements().map((element) => [element.tag, element]));
    elements.set(
      "00081032",
      new Element({
        tag: "00081032",
        vr: "SQ",
        vm: sequence?.vm ?? 0,
        length: sequence?.length ?? 0,
        rawBytes: sequence?.rawBytes ?? new Uint8Array(),
        byteOffset: sequence?.byteOffset ?? 0,
        littleEndian: true,
        specificCharacterSet: ["ISO_IR 100"],
        items: sequence?.items ?? [],
      }),
    );
    const input = new Dataset({
      warnings: [],
      elements,
      ...(parsed.fileMeta !== undefined ? { fileMeta: parsed.fileMeta } : {}),
    });
    const copy = stripCodeMeaning(input).dataset.get("00081032");
    expect(copy).not.toBe(input.get("00081032"));
    expect(copy?.specificCharacterSet).toEqual(["ISO_IR 100"]);
  });

  it("removes a private sequence holding one, and adds no row for it", () => {
    const input = buildPhiDataset({
      extra: [
        { tag: "00190010", vr: "LO", value: pad("ZZSYNTH CREATOR") },
        { tag: "00191001", items: [codeItem(CODE.procedure, PLANTED.procedure)] },
      ],
    });
    const element = stripCodeMeaning(input).dataset.get("00191001");
    expect(element?.privateCreator).toBe(input.get("00191001")?.privateCreator);
    const { text, manifest } = run(input);
    expect(text).not.toContain(PLANTED.procedure);
    expect(manifest.some((entry) => entry.locus.includes("(0008,0104)"))).toBe(false);
  });
});

describe("stripCodeMeaning", () => {
  it("returns the input itself when it holds no Code Meaning", () => {
    const input = buildPhiDataset();
    const { dataset, stripped } = stripCodeMeaning(input);
    expect(dataset).toBe(input);
    expect(stripped).toEqual([]);
  });

  it("reuses an element and an item that hold none", () => {
    const input = buildPhiDataset({
      extra: [
        { tag: "00081032", items: [codeItem(CODE.procedure, PLANTED.procedure)] },
        {
          tag: "00081110", // Referenced Study Sequence: no Code Meaning in it.
          items: [{ elements: [{ tag: "00081150", vr: "UI", value: pad("1.2.3") }] }],
        },
        {
          tag: "00082218",
          items: [
            { elements: [{ tag: "00080100", vr: "SH", value: pad(CODE.anatomic) }] },
            codeItem(CODE.modifier, PLANTED.modifier),
          ],
        },
      ],
    });
    const { dataset, stripped } = stripCodeMeaning(input);
    expect(dataset.get("00081110")).toBe(input.get("00081110"));
    expect(dataset.get("00100010")).toBe(input.get("00100010"));
    expect(dataset.get("00082218")?.items?.[0]).toBe(input.get("00082218")?.items?.[0]);
    expect(dataset.get("00082218")?.items?.[1]).not.toBe(input.get("00082218")?.items?.[1]);
    expect(stripped).toEqual([
      { tag: "00080104", keyword: "Code Meaning", path: [{ tag: "00081032", index: 0 }] },
      { tag: "00080104", keyword: "Code Meaning", path: [{ tag: "00082218", index: 1 }] },
    ]);
  });

  it("keeps the element's own fields on the copy", () => {
    const input = codedDataset();
    const before = input.get("00081032");
    const after = stripCodeMeaning(input).dataset.get("00081032");
    expect(after).not.toBe(before);
    expect(after?.tag).toBe(before?.tag);
    expect(after?.vr).toBe(before?.vr);
    expect(after?.vm).toBe(before?.vm);
    expect(after?.length).toBe(before?.length);
    expect(after?.byteOffset).toBe(before?.byteOffset);
    expect(after?.littleEndian).toBe(before?.littleEndian);
    expect(after?.rawBytes).toEqual(before?.rawBytes);
    expect(after?.items?.[0]?.index).toBe(before?.items?.[0]?.index);
    expect(after?.items?.[0]?.fileOffset).toBe(before?.items?.[0]?.fileOffset);
    expect(after?.items?.[0]?.warnings).toEqual(before?.items?.[0]?.warnings);
  });

  it("keeps the File Meta, and leaves it out of a dataset that has none", () => {
    const input = codedDataset();
    expect(stripCodeMeaning(input).dataset.fileMeta).toBe(input.fileMeta);
    const bare = new Dataset({
      warnings: [],
      elements: new Map(input.elements().map((element) => [element.tag, element])),
    });
    const { dataset } = stripCodeMeaning(bare);
    expect(dataset.fileMeta).toBeUndefined();
    expect(dataset.get("00081032")?.items?.[0]?.has("00080104")).toBe(false);
  });
});

describe("recordCodeMeaningRemovals", () => {
  const report = { attributes: [{ tag: "00100010" }] };

  it("writes each row in the peer's shape, with no context path at the top level", () => {
    const output = stripCodeMeaning(codedDataset()).dataset;
    const { report: out, recorded } = recordCodeMeaningRemovals(output, report, [
      { tag: "00080104", keyword: "Code Meaning", path: [] },
      { tag: "00080104", keyword: "Code Meaning", path: [{ tag: "00081032", index: 0 }] },
      {
        tag: "00080104",
        keyword: "Code Meaning",
        path: [
          { tag: "00082218", index: 0 },
          { tag: "00082220", index: 0 },
        ],
      },
    ]);
    expect(recorded).toBe(true);
    expect(out.attributes).toEqual([
      { tag: "00100010" },
      { tag: "00080104", keyword: "Code Meaning", action: "X", applied: "removed" },
      {
        tag: "00080104",
        keyword: "Code Meaning",
        action: "X",
        applied: "removed",
        contextPath: ["00081032[0]"],
      },
      {
        tag: "00080104",
        keyword: "Code Meaning",
        action: "X",
        applied: "removed",
        contextPath: ["00082218[0]", "00082220[0]"],
      },
    ]);
  });

  it("writes no row for an item the output does not hold, at any step of its path", () => {
    const output = stripCodeMeaning(codedDataset()).dataset;
    const { report: out, recorded } = recordCodeMeaningRemovals(output, report, [
      { tag: "00080104", keyword: "Code Meaning", path: [{ tag: "00081032", index: 1 }] },
      {
        tag: "00080104",
        keyword: "Code Meaning",
        path: [
          { tag: "00091001", index: 0 },
          { tag: "00081032", index: 0 },
        ],
      },
      { tag: "00080104", keyword: "Code Meaning", path: [{ tag: "00081030", index: 0 }] },
    ]);
    expect(recorded).toBe(false);
    expect(out).toBe(report);
  });
});

describe("the refusal", () => {
  it("says what was found and that nothing is returned, naming no value", () => {
    const err = thrownBy(() => {
      assertNoCodeMeaning(codedDataset());
    });
    expect((err as DeidError).message).toBe(
      "a Code Meaning (0008,0104) or Long Code Value (0008,0119) was found in this run's output " +
        "after the pass removed every one it kept; no de-identified dataset or bytes are returned " +
        "for output that still holds that free text",
    );
  });
});

/** One Implicit VR Little Endian code item holding a planted Code Meaning, as UN value bytes. */
function implicitCodeItem(meaning: string): Buffer {
  const body = Buffer.concat([
    implicitElement("00080100", pad(CODE.procedure)),
    implicitElement("00080102", pad(CODE.scheme)),
    implicitElement("00080104", pad(meaning)),
  ]);
  const item = Buffer.concat([Buffer.from([0xfe, 0xff, 0x00, 0xe0]), Buffer.alloc(4), body]);
  item.writeUInt32LE(body.length, 4);
  return item;
}

describe("a sequence sent as UN of a defined length", () => {
  // The reader keeps such a value as opaque UN bytes, so no item of it can be looked inside, while a
  // reader that knows the tag (PS3.5 6.2.2) reads it back as a sequence, Code Meaning included.
  it.each([
    ["Procedure Code Sequence", "00081032"],
    ["Anatomic Region Sequence", "00082218"],
    ["Requested Procedure Code Sequence", "00321064"],
    ["Concept Name Code Sequence", "0040A043"],
    ["View Code Sequence", "00540220"],
  ])("refuses the run for a kept %s it cannot look inside", (_label, tag) => {
    const input = parseDicom(
      buildDicom({
        transferSyntax: TS_EXPLICIT_LE,
        mediaStorageSOPInstanceUID: UID.sop,
        elements: [
          { tag: "00080018", vr: "UI", value: pad(UID.sop) },
          { tag, vr: "UN", value: implicitCodeItem(PLANTED.procedure) },
        ],
      }),
    );
    expect(input.get(tag)?.vr).toBe("UN");
    for (const call of [
      () => deidentifyDicom(input),
      () => deidentifyDicomBuffer(serializeDicom(input, { normalize: true })),
    ]) {
      const err = thrownBy(call);
      expect(err).toBeInstanceOf(DeidError);
      expect((err as DeidError).code).toBe(FATAL_CODES.DEID_FORMAT_UNSUPPORTED);
      expect((err as DeidError).message).not.toContain(PLANTED.procedure);
    }
  });

  it("does not refuse one the profile removes", () => {
    const input = buildPhiDataset({
      extra: [{ tag: "0040100A", vr: "UN", value: implicitCodeItem(PLANTED.reason) }],
    });
    const { dataset, text } = run(input);
    expect(dataset.has("0040100A")).toBe(false);
    expect(text).not.toContain(PLANTED.reason);
  });

  it("does not refuse a UN value whose attribute is not a sequence", () => {
    const input = buildPhiDataset({
      extra: [{ tag: "00181030", vr: "UN", value: pad("ZZSYNTH PROTOCOL") }],
    });
    expect(() => run(input)).not.toThrow();
  });

  it("reads one of undefined length as a sequence and removes its Code Meaning", () => {
    const input = cp246Dataset();
    expect(input.get("00081032")?.vr).toBe("SQ");
    const { text } = run(input);
    expect(text).not.toContain(PLANTED.procedure);
  });
});

describe("assertNoCodeMeaning on a sequence it cannot look inside", () => {
  it("names the sequence by its tag in lower case, and nothing else read from it", () => {
    const err = thrownBy(() => {
      assertNoCodeMeaning(
        buildPhiDataset({
          extra: [{ tag: "0040A043", vr: "UN", value: implicitCodeItem(PLANTED.procedure) }],
        }),
      );
    });
    expect((err as DeidError).code).toBe(FATAL_CODES.DEID_FORMAT_UNSUPPORTED);
    expect((err as DeidError).message).toBe(
      "the sequence (0040,a043) was kept but could not be read into items (a sequence sent as UN of " +
        "a defined length), so a Code Meaning or other free text in it could not be removed; " +
        "nothing was de-identified",
    );
  });

  it("finds one inside an item of a kept sequence", () => {
    const err = thrownBy(() => {
      assertNoCodeMeaning(
        buildPhiDataset({
          extra: [
            {
              tag: "00082218",
              items: [
                {
                  elements: [
                    { tag: "00080100", vr: "SH", value: pad(CODE.anatomic) },
                    { tag: "00082220", vr: "UN", value: implicitCodeItem(PLANTED.modifier) },
                  ],
                },
              ],
            },
          ],
        }),
      );
    });
    expect((err as DeidError).code).toBe(FATAL_CODES.DEID_FORMAT_UNSUPPORTED);
  });

  it("looks past an item that holds none to the next one", () => {
    const err = thrownBy(() => {
      assertNoCodeMeaning(
        buildPhiDataset({
          extra: [
            {
              tag: "00081032",
              items: [
                { elements: [{ tag: "00080100", vr: "SH", value: pad(CODE.procedure) }] },
                codeItem(CODE.procedure, PLANTED.procedure),
              ],
            },
          ],
        }),
      );
    });
    expect((err as DeidError).code).toBe(FATAL_CODES.DEID_OUTPUT_INVALID);
  });
});

describe("an empty UN value of an attribute the dictionary types as a sequence", () => {
  // A zero-length value holds no item, so nothing in it can carry a Code Meaning.
  const RESEARCH_CLEAN = { policy: RESEARCH, annexEOptions: ["CleanDescriptors"] } as const;

  it.each([
    ["Content Sequence under the default policy", "0040A730", {}],
    [
      "Reason for Requested Procedure Code Sequence under Clean Descriptors",
      "0040100A",
      RESEARCH_CLEAN,
    ],
    ["Request Attributes Sequence under Clean Descriptors", "00400275", RESEARCH_CLEAN],
  ] as const)("returns output for %s sent as UN with an item", (_label, tag, options) => {
    const input = buildPhiDataset({
      extra: [{ tag, vr: "UN", value: implicitCodeItem(PLANTED.reason) }],
    });
    const { text } = run(input, options);
    expect(text).not.toContain(PLANTED.reason);
  });

  it("returns output for a zero-length Procedure Code Sequence sent as UN", () => {
    const input = buildPhiDataset({
      extra: [{ tag: "00081032", vr: "UN", value: Buffer.alloc(0) }],
    });
    expect(input.get("00081032")?.length).toBe(0);
    const { text } = run(input);
    for (const planted of Object.values(PLANTED)) expect(text).not.toContain(planted);
  });

  it("passes a zero-length UN sequence to the check", () => {
    expect(() => {
      assertNoCodeMeaning(
        buildPhiDataset({ extra: [{ tag: "00081032", vr: "UN", value: Buffer.alloc(0) }] }),
      );
    }).not.toThrow();
  });
});
