/**
 * Every entry point refuses an `options` argument that is not an object (`null`, a string, a
 * number) with this library's own error, `DEID_POLICY_INVALID`, before it reads anything, and never
 * echoes the value. A native `TypeError` carries no code for a caller to branch on, and a string
 * read as no options would run a pass the caller did not configure.
 *
 * Every document is a committed synthetic fixture or a synthetic dataset built in code.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { parseCcda } from "@cosyte/ccda";
import { serializeDicom } from "@cosyte/dicom";
import { parseHL7 } from "@cosyte/hl7";
import { parseTelecom } from "@cosyte/ncpdp";
import { parseX12 } from "@cosyte/x12";
import { describe, expect, it } from "vitest";

import { DeidError, FATAL_CODES, deidentify } from "../src/index.js";
import { deidentifyCcda } from "../src/ccda/index.js";
import { deidentifyDicom, deidentifyDicomBuffer } from "../src/dicom/index.js";
import { deidentifyFhir, deidentifyFhirJson } from "../src/fhir/index.js";
import { deidentifyHl7, deidentifyHl7String } from "../src/hl7/index.js";
import { deidentifyTelecom, deidentifyTelecomString } from "../src/ncpdp/index.js";
import { deidentifyX12, deidentifyX12String } from "../src/x12/index.js";
import { buildPhiDataset } from "./_helpers/dicom/fixtures.js";
import { readFhir } from "./_helpers/peers.js";

const fixture = (format: string, file: string): string =>
  readFileSync(join(import.meta.dirname, "fixtures", format, file), "utf8");

const HL7 = fixture("hl7", "adt-a01.hl7");
const FHIR = fixture("fhir", "bundle.json");
const X12 = fixture("x12", "837p.edi");
const NCPDP = fixture("ncpdp", "telecom-b1.ncpdp");
const CCDA = fixture("ccda", "ccd.xml");

/** Each entry point, called with `options` in the place of its options argument. */
const ENTRY_POINTS: readonly (readonly [string, (options: never) => unknown])[] = [
  ["deidentify", (o) => deidentify({ loci: [] }, o)],
  ["deidentifyHl7", (o) => deidentifyHl7(parseHL7(HL7), o)],
  ["deidentifyHl7String", (o) => deidentifyHl7String(HL7, o)],
  ["deidentifyFhir", (o) => deidentifyFhir(readFhir(FHIR), o)],
  ["deidentifyFhirJson", (o) => deidentifyFhirJson(FHIR, o)],
  ["deidentifyX12", (o) => deidentifyX12(parseX12(X12), o)],
  ["deidentifyX12String", (o) => deidentifyX12String(X12, o)],
  ["deidentifyTelecom", (o) => deidentifyTelecom(parseTelecom(NCPDP), o)],
  ["deidentifyTelecomString", (o) => deidentifyTelecomString(NCPDP, o)],
  ["deidentifyCcda", (o) => deidentifyCcda(parseCcda(CCDA), o)],
  ["deidentifyDicom", (o) => deidentifyDicom(buildPhiDataset(), o)],
  [
    "deidentifyDicomBuffer",
    (o) => deidentifyDicomBuffer(serializeDicom(buildPhiDataset(), { normalize: true }), o),
  ],
];

/** An object that is no document of any format. */
const NO_DOCUMENT: object = {};

/** Each adapter entry point, called with no document it could read and `options`. */
const ON_NO_DOCUMENT: readonly (readonly [string, (options: never) => unknown])[] = [
  ["deidentifyHl7", (o) => deidentifyHl7(NO_DOCUMENT as never, o)],
  ["deidentifyHl7String", (o) => deidentifyHl7String("", o)],
  ["deidentifyFhir", (o) => deidentifyFhir(NO_DOCUMENT as never, o)],
  ["deidentifyFhirJson", (o) => deidentifyFhirJson("", o)],
  ["deidentifyX12", (o) => deidentifyX12(NO_DOCUMENT as never, o)],
  ["deidentifyX12String", (o) => deidentifyX12String("", o)],
  ["deidentifyTelecom", (o) => deidentifyTelecom(NO_DOCUMENT as never, o)],
  ["deidentifyTelecomString", (o) => deidentifyTelecomString("", o)],
  ["deidentifyCcda", (o) => deidentifyCcda(NO_DOCUMENT as never, o)],
  ["deidentifyDicom", (o) => deidentifyDicom(NO_DOCUMENT as never, o)],
  ["deidentifyDicomBuffer", (o) => deidentifyDicomBuffer(new Uint8Array(0), o)],
];

describe("every entry point, given options that are not an object", () => {
  it.each(ON_NO_DOCUMENT)("%s refuses the options before it reads the document", (_, run) => {
    expect(() => run(null as never)).toThrowError(
      expect.objectContaining({ code: FATAL_CODES.DEID_POLICY_INVALID }),
    );
  });

  it.each(ENTRY_POINTS)("%s refuses with DEID_POLICY_INVALID and never echoes them", (_, run) => {
    for (const options of [null, "ZZOPTIONSSENTINEL", 42, true]) {
      let thrown: unknown;
      try {
        run(options as never);
      } catch (err) {
        thrown = err;
      }
      expect(thrown).toBeInstanceOf(DeidError);
      expect(thrown).toMatchObject({ code: FATAL_CODES.DEID_POLICY_INVALID });
      expect((thrown as Error).message).not.toContain("ZZ");
    }
  });

  it.each(ENTRY_POINTS)("%s still runs with an empty options object", (_, run) => {
    const empty: object = {};
    expect(() => run(empty as never)).not.toThrow();
  });
});
