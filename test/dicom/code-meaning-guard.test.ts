/**
 * **DICOM: a Code Meaning left in the output refuses the pass.**
 *
 * This adapter takes every Code Meaning `(0008,0104)` out of a copy of the input, and the delegated
 * pass encodes each sequence it keeps from those items. That rests on how the peer writes a kept
 * sequence, so the returned dataset and the bytes read back are both checked. On a real run neither
 * check ever finds one, so the two refusals are driven here by standing in for the peer: a pass that
 * hands back a dataset still holding a Code Meaning, and a reader that reads one back from the bytes.
 * Each returns no dataset and no bytes.
 *
 * Everything is synthetic and built in memory.
 */

import * as dicom from "@cosyte/dicom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { DeidError, FATAL_CODES } from "../../src/index.js";
import { deidentifyDicom } from "../../src/dicom/index.js";
import { buildPhiDataset, pad } from "../_helpers/dicom/fixtures.js";

vi.mock("@cosyte/dicom", async (importOriginal) => {
  const real = await importOriginal<typeof dicom>();
  return {
    ...real,
    deidentify: vi.fn(real.deidentify),
    serializeDicom: vi.fn(real.serializeDicom),
    parseDicom: vi.fn(real.parseDicom),
  };
});

/** Plainly fake text in a Code Meaning. */
const PLANTED = "ZZSYNTH GUARD MEANING";

/** A dataset with a Procedure Code Sequence whose item holds a Code Meaning. */
function withCodeMeaning(): dicom.Dataset {
  return buildPhiDataset({
    extra: [
      {
        tag: "00081032",
        items: [
          {
            elements: [
              { tag: "00080100", vr: "SH", value: pad("ZZPROC01") },
              { tag: "00080102", vr: "SH", value: pad("99ZZSYN") },
              { tag: "00080104", vr: "LO", value: pad(PLANTED) },
            ],
          },
        ],
      },
    ],
  });
}

/** Run one pass and return what it threw, asserting it returned nothing. */
function refusal(input: dicom.Dataset): DeidError {
  let returned: unknown;
  let thrown: unknown;
  try {
    returned = deidentifyDicom(input);
  } catch (err) {
    thrown = err;
  }
  expect(returned).toBeUndefined();
  expect(thrown).toBeInstanceOf(DeidError);
  return thrown as DeidError;
}

beforeEach(() => {
  vi.mocked(dicom.deidentify).mockClear();
  vi.mocked(dicom.serializeDicom).mockClear();
  vi.mocked(dicom.parseDicom).mockClear();
});

describe("a Code Meaning left in the output", () => {
  it("NON-VACUITY: a real run over a dataset with a Code Meaning returns output", () => {
    const { dataset } = deidentifyDicom(withCodeMeaning());
    expect(dataset.get("00081032")?.items?.[0]?.has("00080104")).toBe(false);
  });

  it("refuses a pass that hands back a dataset still holding one, before anything is written", async () => {
    const real = await vi.importActual<typeof dicom>("@cosyte/dicom");
    const input = withCodeMeaning();
    vi.mocked(dicom.deidentify).mockImplementationOnce((dataset, options) => {
      const result = real.deidentify(dataset, options);
      // The report of the real run, over a dataset that kept its Code Meaning.
      return { ...result, dataset: withCodeMeaning() };
    });
    const err = refusal(input);
    expect(err.code).toBe(FATAL_CODES.DEID_OUTPUT_INVALID);
    expect(err.message).toContain("Code Meaning");
    expect(err.message).not.toContain(PLANTED);
    expect(dicom.serializeDicom).not.toHaveBeenCalled();
  });

  it("refuses bytes that read back holding one beside a declaration that reads back whole", () => {
    const input = withCodeMeaning();
    // What a real run writes, read back with a Code Meaning sequence added beside the declaration.
    const real = deidentifyDicom(withCodeMeaning()).dataset;
    const elements = new Map(real.elements().map((element) => [element.tag, element]));
    const planted = input.get("00081032");
    if (planted !== undefined) elements.set(planted.tag, planted);
    vi.mocked(dicom.parseDicom).mockReturnValueOnce(new dicom.Dataset({ warnings: [], elements }));
    const err = refusal(input);
    expect(err.code).toBe(FATAL_CODES.DEID_OUTPUT_INVALID);
    expect(err.message).toContain("Code Meaning");
    expect(err.message).not.toContain(PLANTED);
  });
});
