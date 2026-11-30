/**
 * An error from a format's parser never leaves this library as it was thrown.
 *
 * Several `@cosyte/*` parsers put raw bytes of the input on their parse error, for debugging: a
 * `snippet` field holding the first characters of an HL7 v2 message or an X12 interchange, or 16 bytes
 * of a DICOM file as hex. A caller who logs what a de-identifier throws must not log a patient's name
 * through it, so every entry point that hands input to a parser throws this library's own `DeidError`
 * instead, with a fixed message, its code, the parser's code where that code is a member of the
 * parser's published registry, and, for DICOM, a byte offset into the caller's own buffer.
 *
 * Every input below is synthetic, and each one puts an invented name in the bytes the parser fails on.
 */

import { Buffer } from "node:buffer";
import { inspect } from "node:util";

import { describe, expect, it } from "vitest";
import { CcdaDocument, DEFAULT_LIMITS, parseCcda } from "@cosyte/ccda";
import { Dataset, DicomParseError, OFFSET_FRAMES, VERSION as DICOM_VERSION } from "@cosyte/dicom";

import {
  createDeidContext,
  defineDeidPolicy,
  DeidError,
  FATAL_CODES,
  SAFE_HARBOR_CATEGORIES,
} from "../src/index.js";
import { deidentifyCcda } from "../src/ccda/index.js";
import { deidentifyDicom, deidentifyDicomBuffer } from "../src/dicom/index.js";
import { deidentifyFhirJson } from "../src/fhir/index.js";
import { deidentifyHl7String } from "../src/hl7/index.js";
import { deidentifyTelecomString } from "../src/ncpdp/index.js";
import { deidentifyX12String } from "../src/x12/index.js";
import { knownCodes, parserCodeOf, readOrRefuse, rereadOrRefuse } from "../src/peer-error.js";
import {
  delegateOrRefuse,
  dicomInputOffset,
  invalidOptionsCode,
} from "../src/dicom/peer-errors.js";
import { buildDicom } from "./_helpers/dicom/build-dicom.js";
import { buildPhiDataset, pad, TS_EXPLICIT_LE } from "./_helpers/dicom/fixtures.js";
import { ccdaCode, ccdaFirstLine, fhirCode, hl7Code } from "./_helpers/peers.js";

/** The invented name planted next to every failure. Declared synthetic in the allow-list. */
const FAMILY = "ZZFAMILY";
const GIVEN = "ZZGIVEN";
const PLANTED = `${FAMILY}^${GIVEN}`;

/** A token as lowercase hex, spaced the way a DICOM snippet prints bytes, and unspaced. */
function hexForms(token: string): readonly string[] {
  const pairs = [...Buffer.from(token, "latin1")].map((byte) => byte.toString(16).padStart(2, "0"));
  return [pairs.join(" "), pairs.join("")];
}

/** Everything a caller's logger or error reporter could print from a thrown value. */
function surfaces(err: unknown): string {
  const out: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = err;
  while (typeof current === "object" && current !== null && !seen.has(current)) {
    seen.add(current);
    const record = current as Record<PropertyKey, unknown>;
    out.push(inspect(current, { showHidden: true, depth: Infinity, getters: true }));
    out.push(JSON.stringify(current) ?? "");
    for (const key of Reflect.ownKeys(current)) {
      out.push(String(key), inspect(record[key], { showHidden: true, depth: Infinity }));
    }
    out.push(String(record["message"]), String(record["stack"]));
    current = record["cause"];
  }
  if (current !== undefined) out.push(inspect(current));
  return out.join("\n");
}

/** Run `fn` and hand back what it threw, failing the test when it returns. */
function thrown(fn: () => unknown): unknown {
  try {
    fn();
  } catch (err) {
    return err;
  }
  throw new Error("expected the call to throw");
}

/** No form of the planted name appears anywhere on the thrown value. */
function expectNoPlantedName(err: unknown): void {
  const text = surfaces(err);
  const lower = text.toLowerCase();
  for (const token of [FAMILY, GIVEN]) {
    expect(text).not.toContain(token);
    for (const hex of hexForms(token)) expect(lower).not.toContain(hex);
  }
}

interface Expected {
  readonly code: string;
  readonly parserCode?: string;
  readonly byteOffset?: number;
  readonly label: string;
}

/** The thrown value is this library's error, carrying only what the refusal promises. */
function expectRefusal(err: unknown, expected: Expected): void {
  expect(err).toBeInstanceOf(DeidError);
  const error = err as DeidError;
  expect(error.name).toBe("DeidError");
  expect(error.code).toBe(expected.code);
  expect(error.parserCode).toBe(expected.parserCode);
  expect(error.byteOffset).toBe(expected.byteOffset);
  expect(Object.hasOwn(error, "parserCode")).toBe(expected.parserCode !== undefined);
  expect(Object.hasOwn(error, "byteOffset")).toBe(expected.byteOffset !== undefined);
  expect(Object.hasOwn(error, "cause")).toBe(false);
  expect(Object.hasOwn(error, "snippet")).toBe(false);
  expect(error.message).toContain(expected.label);
  expectNoPlantedName(err);
}

const UNPARSEABLE = FATAL_CODES.DEID_INPUT_UNPARSEABLE;

/**
 * A `@cosyte/dicom` code as the installed release spells it. The peer range admits 0.1 and 0.2, and
 * 0.2 renamed these codes, so the lowest-peers job reads the 0.1 name and every other job the 0.2 one.
 */
const dicomCode = (v01: string, v02: string): string =>
  DICOM_VERSION.startsWith("0.1.") ? v01 : v02;

describe("the leak sweep this file relies on", () => {
  it("finds a planted name in a DICOM-style hex snippet, a cause and a plain field", () => {
    expect(() => expectNoPlantedName({ snippet: hexForms(FAMILY)[0] })).toThrow();
    expect(() => expectNoPlantedName(new Error("fixed", { cause: { value: GIVEN } }))).toThrow();
    expect(() =>
      expectNoPlantedName(Object.assign(new Error("fixed"), { path: FAMILY })),
    ).toThrow();
    expect(() => expectNoPlantedName(new Error("fixed"))).not.toThrow();
  });
});

describe("deidentifyDicomBuffer, on bytes the DICOM parser refuses", () => {
  it("refuses a buffer with no DICOM magic whose first bytes are a name", () => {
    const bytes = Buffer.concat([Buffer.from(PLANTED, "latin1"), Buffer.alloc(16)]);
    expectRefusal(
      thrown(() => deidentifyDicomBuffer(bytes)),
      {
        code: UNPARSEABLE,
        parserCode: dicomCode("NOT_DICOM_PART_10", "DICOM_NOT_PART_10"),
        byteOffset: 0,
        label: "DICOM",
      },
    );
  });

  it("refuses a truncated File Meta group that holds a name, with the offset into the buffer", () => {
    const bytes = Buffer.concat([
      Buffer.alloc(128),
      Buffer.from("DICM", "latin1"),
      Buffer.from(`${PLANTED}XX`, "latin1"),
    ]);
    expectRefusal(
      thrown(() => deidentifyDicomBuffer(bytes)),
      {
        code: UNPARSEABLE,
        parserCode: dicomCode("INVALID_FILE_META", "DICOM_INVALID_FILE_META"),
        byteOffset: 132,
        label: "DICOM",
      },
    );
  });

  it("refuses an empty buffer", () => {
    expectRefusal(
      thrown(() => deidentifyDicomBuffer(new Uint8Array(0))),
      {
        code: UNPARSEABLE,
        parserCode: dicomCode("EMPTY_INPUT", "DICOM_EMPTY_INPUT"),
        byteOffset: 0,
        label: "DICOM",
      },
    );
  });
});

describe("deidentifyDicom, when the delegated Annex E pass refuses", () => {
  it("refuses an object under a JPIP Referenced Transfer Syntax", () => {
    const base = buildPhiDataset({ extra: [{ tag: "00104000", vr: "LT", value: pad(PLANTED) }] });
    const elements = new Map(base.elements().map((el) => [el.tag, el]));
    const jpip = new Dataset({
      warnings: [],
      elements,
      fileMeta: { transferSyntaxUID: "1.2.840.10008.1.2.4.94" },
    });
    expectRefusal(
      thrown(() => deidentifyDicom(jpip)),
      {
        code: FATAL_CODES.DEID_FORMAT_UNSUPPORTED,
        parserCode: dicomCode(
          "UNSUPPORTED_TRANSFER_SYNTAX",
          "DICOM_DEIDENT_UNSUPPORTED_TRANSFER_SYNTAX",
        ),
        label: "Annex E",
      },
    );
  });

  it("refuses a UID root the pass cannot use, without repeating it", () => {
    expectRefusal(
      thrown(() => deidentifyDicom(buildPhiDataset(), { uidRoot: PLANTED })),
      {
        code: FATAL_CODES.DEID_POLICY_INVALID,
        parserCode: dicomCode("INVALID_OPTIONS", "DICOM_DEIDENT_INVALID_OPTIONS"),
        label: "uidRoot",
      },
    );
  });

  it("refuses the same UID root on the buffer entry point", () => {
    const bytes = buildDicom({ transferSyntax: TS_EXPLICIT_LE, elements: [] });
    expectRefusal(
      thrown(() => deidentifyDicomBuffer(bytes, { uidRoot: `2.25.${FAMILY}` })),
      {
        code: FATAL_CODES.DEID_POLICY_INVALID,
        parserCode: dicomCode("INVALID_OPTIONS", "DICOM_DEIDENT_INVALID_OPTIONS"),
        label: "uidRoot",
      },
    );
  });
});

describe("deidentifyHl7String, on text the HL7 v2 parser refuses", () => {
  it("refuses a message whose first segment is a name rather than MSH", () => {
    expectRefusal(
      thrown(() => deidentifyHl7String(`${PLANTED}|1\rPID|1||||${PLANTED}`)),
      { code: UNPARSEABLE, parserCode: hl7Code("NO_MSH_SEGMENT"), label: "HL7 v2" },
    );
  });

  it("refuses an MSH segment whose encoding characters run into a name", () => {
    expectRefusal(
      thrown(() => deidentifyHl7String(`MSH${FAMILY}`)),
      { code: UNPARSEABLE, parserCode: hl7Code("INVALID_ENCODING_CHARACTERS"), label: "HL7 v2" },
    );
  });
});

describe("deidentifyX12String, on text the X12 parser refuses", () => {
  it("refuses an interchange that starts with a name rather than ISA", () => {
    expectRefusal(
      thrown(() => deidentifyX12String(`${FAMILY}*${GIVEN}~`)),
      { code: UNPARSEABLE, parserCode: "X12_NO_ISA_HEADER", label: "X12" },
    );
  });

  it("refuses a truncated ISA that holds a name", () => {
    expectRefusal(
      thrown(() => deidentifyX12String(`ISA*00*${FAMILY}*${GIVEN}`)),
      { code: UNPARSEABLE, parserCode: "X12_ISA_TOO_SHORT", label: "X12" },
    );
  });
});

describe("deidentifyTelecomString, on text the NCPDP Telecom parser refuses", () => {
  it("refuses text too short for a Transaction Header", () => {
    expectRefusal(
      thrown(() => deidentifyTelecomString(PLANTED)),
      { code: UNPARSEABLE, parserCode: "NCPDP_TELECOM_NO_HEADER", label: "NCPDP Telecom" },
    );
  });
});

describe("deidentifyFhirJson, on text the FHIR parser refuses", () => {
  it("refuses malformed JSON that stops after a name", () => {
    expectRefusal(
      thrown(() => deidentifyFhirJson(`{"resourceType":"Patient","name":[{"family":"${FAMILY}"`)),
      { code: UNPARSEABLE, parserCode: fhirCode("MALFORMED_JSON"), label: "FHIR" },
    );
  });
});

describe("deidentifyCcda, on a document its own re-read refuses", () => {
  it("refuses a document whose source nests deeper than the adapter reads", () => {
    const nested = `<text>${"<a>".repeat(1_100)}${PLANTED}${"</a>".repeat(1_100)}</text>`;
    const xml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<ClinicalDocument xmlns="urn:hl7-org:v3">' +
      nested +
      "</ClinicalDocument>";
    // `@cosyte/ccda` 0.1 reads it under a raised depth limit. 0.2 only lets a limit tighten, so it
    // refuses the text itself, and a document is handed over that reads its source through its own
    // `toString`, the way the adapter reads every document.
    const doc = ccdaFirstLine
      ? parseCcda(xml, { limits: { maxDepth: 5_000 } })
      : ({ toString: () => xml } as unknown as CcdaDocument);
    if (!ccdaFirstLine) expect(() => parseCcda(xml, { limits: { maxDepth: 5_000 } })).toThrow();
    expectRefusal(
      thrown(() => deidentifyCcda(doc)),
      { code: UNPARSEABLE, parserCode: ccdaCode("ELEMENT_DEPTH_LIMIT_EXCEEDED"), label: "C-CDA" },
    );
  });
});

describe("deidentifyCcda, on output its parser refuses", () => {
  it(
    "refuses output that a keyed surrogate grew past the size cap the input was under",
    { timeout: 60_000 },
    () => {
      // Thousands of one-character record numbers, each replaced by a 64-character surrogate, beside
      // comments that bring the input just under the parser's default byte cap. The filler is many
      // 64 KiB comments rather than one: under Bun, the XML reader refuses a single comment of tens
      // of megabytes as not well-formed, which would stop the input re-read instead.
      const ids = `<id root="2.16.840.1.113883.19.5" extension="${FAMILY.slice(0, 1)}"/>`.repeat(
        30_000,
      );
      const head = `<?xml version="1.0" encoding="UTF-8"?><ClinicalDocument xmlns="urn:hl7-org:v3"><recordTarget><patientRole>${ids}</patientRole></recordTarget><!--${PLANTED}-->`;
      const tail = "</ClinicalDocument>";
      const chunk = `<!--${"x".repeat(65_536 - 7)}-->`;
      const fill = DEFAULT_LIMITS.maxInputBytes - 600_000 - head.length - tail.length;
      const xml = head + chunk.repeat(Math.floor(fill / chunk.length)) + tail;
      expect(xml.length).toBeLessThan(DEFAULT_LIMITS.maxInputBytes);
      const policy = defineDeidPolicy({
        name: "keyed",
        transforms: { [SAFE_HARBOR_CATEGORIES.MRN]: "pseudonymize" },
      });
      const context = createDeidContext({ key: "peer-error-test-key-synthetic-01" });
      const err = thrown(() => deidentifyCcda(parseCcda(xml), { policy, context }));
      expectRefusal(err, {
        code: FATAL_CODES.DEID_OUTPUT_INVALID,
        parserCode: ccdaCode("INPUT_SIZE_LIMIT_EXCEEDED"),
        label: "C-CDA",
      });
    },
  );

  it("refuses a document built by hand, which retains no source XML", () => {
    const parsed = parseCcda(
      '<?xml version="1.0" encoding="UTF-8"?><ClinicalDocument xmlns="urn:hl7-org:v3"/>',
    );
    // Every field the parser set, and no source XML: the spread does not copy the private one.
    const fields: object = { ...parsed };
    const handBuilt = new CcdaDocument(fields as ConstructorParameters<typeof CcdaDocument>[0]);
    expect(() => handBuilt.toString()).toThrow();
    for (const doc of [handBuilt, null as unknown as CcdaDocument]) {
      expectRefusal(
        thrown(() => deidentifyCcda(doc)),
        { code: FATAL_CODES.EMPTY_INPUT, label: "parseCcda" },
      );
    }
  });

  it("refuses a plain object, read through its own toString, as XML its parser will not read", () => {
    expectRefusal(
      thrown(() => deidentifyCcda({} as unknown as CcdaDocument)),
      { code: UNPARSEABLE, parserCode: ccdaCode("NOT_WELL_FORMED_XML"), label: "C-CDA" },
    );
  });
});

describe("the output re-read", () => {
  it("returns what the re-read returns, and refuses keeping a known parser code", () => {
    const known = knownCodes({ A_CODE: "A_CODE" });
    expect(rereadOrRefuse("ccda", known, () => 7)).toBe(7);
    const err = thrown(() =>
      rereadOrRefuse("ccda", known, () => {
        throw Object.assign(new Error(PLANTED), { code: "A_CODE" });
      }),
    );
    expectRefusal(err, {
      code: FATAL_CODES.DEID_OUTPUT_INVALID,
      parserCode: "A_CODE",
      label: "C-CDA",
    });
    expect((err as DeidError).message).toBe(
      "the C-CDA parser refused the de-identified output, so no document is returned; the parser's " +
        "own error is not passed on, because it can carry bytes of the document",
    );
  });
});

describe("the output re-read, on a code no registry holds", () => {
  it("refuses with no parser code", () => {
    const err = thrown(() =>
      rereadOrRefuse("ccda", knownCodes({ A_CODE: "A_CODE" }), () => {
        throw Object.assign(new Error(PLANTED), { code: FAMILY });
      }),
    );
    expectRefusal(err, { code: FATAL_CODES.DEID_OUTPUT_INVALID, label: "C-CDA" });
  });
});

describe("the parser code a refusal keeps", () => {
  const known = knownCodes({ A_CODE: "A_CODE" }, { B_CODE: "B_CODE" });

  it("keeps a code from any registry it was built from", () => {
    expect(parserCodeOf({ code: "A_CODE" }, known)).toBe("A_CODE");
    expect(parserCodeOf({ code: "B_CODE" }, known)).toBe("B_CODE");
  });

  it("withholds a code that is not a registry member, and anything that is not a string", () => {
    expect(parserCodeOf({ code: FAMILY }, known)).toBeUndefined();
    expect(parserCodeOf({ code: 7 }, known)).toBeUndefined();
    expect(parserCodeOf({}, known)).toBeUndefined();
    expect(parserCodeOf(null, known)).toBeUndefined();
    expect(parserCodeOf("A_CODE", known)).toBeUndefined();
  });

  it("refuses with neither field when the thrown value carries no known code", () => {
    const err = thrown(() =>
      readOrRefuse("hl7", known, () => {
        throw Object.assign(new Error(PLANTED), { code: FAMILY, snippet: PLANTED });
      }),
    );
    expectRefusal(err, { code: UNPARSEABLE, label: "HL7 v2" });
    expect((err as DeidError).message).toBe(
      "the HL7 v2 parser refused the input, so there is no document to de-identify; the parser's " +
        "own error is not passed on, because it can carry bytes of the input",
    );
  });

  it("returns what the read returns when it does not throw", () => {
    expect(readOrRefuse("x12", known, () => 42)).toBe(42);
  });
});

describe("the option-refusal code of either @cosyte/dicom line", () => {
  it("reads the 0.2 key, and the 0.1 key when the registry has only that one", () => {
    expect(
      invalidOptionsCode({
        DICOM_DEIDENT_INVALID_OPTIONS: "DICOM_DEIDENT_INVALID_OPTIONS",
        INVALID_OPTIONS: "INVALID_OPTIONS",
      }),
    ).toBe("DICOM_DEIDENT_INVALID_OPTIONS");
    expect(invalidOptionsCode({ INVALID_OPTIONS: "INVALID_OPTIONS" })).toBe("INVALID_OPTIONS");
  });
});

describe("the DICOM byte offset a refusal keeps", () => {
  const at = (offset: number, frame: string): DicomParseError =>
    new DicomParseError(
      dicomCode("INVALID_FILE_META", "DICOM_INVALID_FILE_META") as DicomParseError["code"],
      "fixed",
      offset,
      frame as typeof OFFSET_FRAMES.INPUT,
    );

  it("keeps an offset counted from the start of the caller's buffer", () => {
    expect(dicomInputOffset(at(10, OFFSET_FRAMES.INPUT))).toBe(10);
    expect(dicomInputOffset(at(0, OFFSET_FRAMES.INPUT))).toBe(0);
  });

  it("withholds an offset counted in another frame, a broken offset, and any other error", () => {
    expect(dicomInputOffset(at(10, OFFSET_FRAMES.VALUE_SLICE))).toBeUndefined();
    expect(dicomInputOffset(at(-1, OFFSET_FRAMES.INPUT))).toBeUndefined();
    expect(dicomInputOffset(at(1.5, OFFSET_FRAMES.INPUT))).toBeUndefined();
    expect(dicomInputOffset(Object.assign(new Error("x"), { byteOffset: 3 }))).toBeUndefined();
  });
});

describe("the delegated DICOM pass, on an error that is not its own", () => {
  it("refuses with no parser code, and returns what the pass returns when it does not throw", () => {
    const err = thrown(() =>
      delegateOrRefuse(() => {
        throw new TypeError(PLANTED);
      }),
    );
    expectRefusal(err, { code: FATAL_CODES.DEID_FORMAT_UNSUPPORTED, label: "Annex E" });
    expect(delegateOrRefuse(() => "done")).toBe("done");
  });
});

describe("an error with no parser detail", () => {
  it("carries neither field as an own property", () => {
    const err = new DeidError(FATAL_CODES.EMPTY_INPUT, "fixed");
    expect(Object.hasOwn(err, "parserCode")).toBe(false);
    expect(Object.hasOwn(err, "byteOffset")).toBe(false);
    expect(JSON.stringify(err)).toBe('{"code":"EMPTY_INPUT","name":"DeidError"}');
  });
});
