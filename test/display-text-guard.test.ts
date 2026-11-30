/**
 * **The output check behind each display-text removal refuses a run that leaves one behind.**
 *
 * The HL7 v2, FHIR and C-CDA adapters remove the display text beside every code they keep, and then
 * read their own output back: a display text found there refuses the run with `DEID_OUTPUT_INVALID`
 * and returns nothing. On a real run the check never finds one, so it is driven here by standing in
 * for each applier with one that writes nothing back. With `keepDisplayText` the check does not run,
 * since the text is there on purpose.
 *
 * Every value is synthetic and built here.
 */

import { parseCcda } from "@cosyte/ccda";
import { afterEach, describe, expect, it, vi } from "vitest";

import * as hl7Apply from "../src/hl7/apply.js";
import * as fhirApply from "../src/fhir/apply.js";
import * as ccdaApply from "../src/ccda/apply.js";
import {
  createDeidContext,
  DeidError,
  defineDeidPolicy,
  FATAL_CODES,
  type DeidOptions,
} from "../src/index.js";
import { deidentifyHl7String } from "../src/hl7/index.js";
import { deidentifyFhirJson } from "../src/fhir/index.js";
import { deidentifyCcda } from "../src/ccda/index.js";

vi.mock("../src/hl7/apply.js", async (importOriginal) => {
  const real = await importOriginal<typeof hl7Apply>();
  return { ...real, applyHl7: vi.fn(real.applyHl7) };
});
vi.mock("../src/fhir/apply.js", async (importOriginal) => {
  const real = await importOriginal<typeof fhirApply>();
  return { ...real, applyFhir: vi.fn(real.applyFhir) };
});
vi.mock("../src/ccda/apply.js", async (importOriginal) => {
  const real = await importOriginal<typeof ccdaApply>();
  return { ...real, applyCcda: vi.fn(real.applyCcda) };
});

afterEach(() => {
  vi.mocked(hl7Apply.applyHl7).mockRestore();
  vi.mocked(fhirApply.applyFhir).mockRestore();
  vi.mocked(ccdaApply.applyCcda).mockRestore();
});

const ctx = createDeidContext({ key: "display-text-guard-synthetic-key", patientId: "p" });
const KEEPS = defineDeidPolicy({ name: "synthetic-guard-keeps-display-text" });
const TEXT = "ZZGUARDTEXT";

const HL7 = [
  "MSH|^~\\&|ZZAPP|ZZFAC|ZZRCV|ZZRFAC|20200101||ORU^R01|ZZMSG9|P|2.5.1",
  `OBR|1|||ZZSVC^${TEXT}^L`,
].join("\r");
const FHIR = JSON.stringify({
  resourceType: "Observation",
  status: "final",
  code: { coding: [{ code: "ZZ-1", display: TEXT }] },
});
const CCDA = `<?xml version="1.0" encoding="UTF-8"?>
<ClinicalDocument xmlns="urn:hl7-org:v3">
  <code code="ZZ-1" codeSystem="2.16.840.1.113883.19.99" displayName="${TEXT}"/>
</ClinicalDocument>`;

/** The three runs, each through its adapter's entry point. */
const RUNS: readonly (readonly [string, (options: DeidOptions) => string])[] = [
  ["HL7 v2", (options) => deidentifyHl7String(HL7, { context: ctx, ...options }).hl7],
  ["FHIR", (options) => deidentifyFhirJson(FHIR, { context: ctx, ...options }).json],
  [
    "C-CDA",
    (options) => deidentifyCcda(parseCcda(CCDA), { context: ctx, ...options }).document.toString(),
  ],
];

/** Make each applier write nothing back, so the display text stays where it was. */
function applyNothing(): void {
  vi.mocked(hl7Apply.applyHl7).mockImplementation((msg) => msg);
  vi.mocked(fhirApply.applyFhir).mockImplementation((resource) => resource);
  vi.mocked(ccdaApply.applyCcda).mockImplementation(() => undefined);
}

describe("an applier that leaves display text behind", () => {
  it.each(RUNS)("refuses the %s run, returning nothing and naming no value", (_name, run) => {
    applyNothing();
    let returned: unknown;
    let thrown: unknown;
    try {
      returned = run({});
    } catch (err) {
      thrown = err;
    }
    expect(returned).toBeUndefined();
    expect(thrown).toBeInstanceOf(DeidError);
    expect((thrown as DeidError).code).toBe(FATAL_CODES.DEID_OUTPUT_INVALID);
    expect((thrown as DeidError).message).not.toContain(TEXT);
  });

  it.each(RUNS)("does not check the %s run when the caller kept the text", (_name, run) => {
    applyNothing();
    expect(run({ policy: KEEPS, keepDisplayText: true })).toContain(TEXT);
  });

  it.each(RUNS)("returns the %s run once the applier removes it", (_name, run) => {
    expect(run({})).not.toContain(TEXT);
  });
});
