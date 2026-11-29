/**
 * The R4 `data-absent-reason` extension stands in for a value FHIR requires and the sender does not
 * have (`MessageHeader.source.endpoint` when the source system has no address). Its one value is a
 * `code` R4 binds, required, to a closed set of fifteen codes (`unknown`, `masked`, ...), so it can
 * carry no identifying text. It is kept, on a primitive's `_`-sibling and on a complex element,
 * when it is exactly the `url` and a `valueCode` from that set. Every other shape stays blocked as
 * every extension value is: a free-text value, a code outside the set, any other key, a nested
 * extension, a look-alike url, a modifier extension, and a reason nested in another extension.
 *
 * Every value here is synthetic (`ZZ` tokens, example.org urls).
 */

import { describe, expect, it } from "vitest";

import { createDeidContext, profileOptions, SAFE_HARBOR_PROFILE } from "../../src/index.js";
import { deidentifyFhir, deidentifyFhirJson } from "../../src/fhir/index.js";
import { parseResource } from "@cosyte/fhir";

const ctx = createDeidContext({ key: "data-absent-reason-synthetic-hmac", patientId: "p" });
const OPTIONS = profileOptions(SAFE_HARBOR_PROFILE, ctx);

const URL = "http://hl7.org/fhir/StructureDefinition/data-absent-reason";
const REASON = { url: URL, valueCode: "unknown" };

function run(resource: unknown, options = {}) {
  return deidentifyFhirJson(JSON.stringify(resource), { ...OPTIONS, ...options });
}

function blockedLoci(resource: unknown): string[] {
  return run(resource)
    .manifest.filter((m) => m.disposition === "blocked")
    .map((m) => m.locus);
}

/** A message Bundle in the shape an HL7 v2 to FHIR conversion writes. */
const MESSAGE = {
  resourceType: "Bundle",
  type: "message",
  entry: [
    {
      fullUrl: "urn:uuid:00000000-0000-4000-8000-000000000001",
      resource: {
        resourceType: "MessageHeader",
        eventCoding: { system: "http://terminology.hl7.org/CodeSystem/v2-0003", code: "A01" },
        source: { name: "ZZSENDINGAPP", _endpoint: { extension: [REASON] } },
      },
    },
  ],
};

describe("a data-absent-reason is kept", () => {
  it("on a primitive's _-sibling: no blocked row, and the output still carries it", () => {
    const { json, manifest } = run(MESSAGE);
    expect(manifest.filter((m) => m.disposition === "blocked")).toEqual([]);
    const out = JSON.parse(json) as {
      entry: { resource: { source: Record<string, unknown> } }[];
    };
    expect(out.entry[0]?.resource.source).toEqual({
      name: "ZZSENDINGAPP",
      _endpoint: { extension: [REASON] },
    });
  });

  it("on a complex element, with every code of the R4 set", () => {
    const codes = [
      "unknown",
      "asked-unknown",
      "temp-unknown",
      "not-asked",
      "asked-declined",
      "masked",
      "not-applicable",
      "unsupported",
      "as-text",
      "error",
      "not-a-number",
      "negative-infinity",
      "positive-infinity",
      "not-performed",
      "not-permitted",
    ];
    for (const valueCode of codes) {
      const resource = {
        resourceType: "Observation",
        status: "final",
        code: { coding: [{ system: "http://loinc.org", code: "2951-2" }] },
        valueSampledData: {
          origin: { extension: [{ url: URL, valueCode }] },
          period: 1,
          dimensions: 1,
          data: "1 2",
        },
      };
      const { json, manifest } = run(resource);
      expect(manifest.filter((m) => m.disposition === "blocked")).toEqual([]);
      expect(JSON.parse(json)).toMatchObject({
        valueSampledData: { origin: { extension: [{ url: URL, valueCode }] } },
      });
    }
  });

  it("beside an element id, which is replaced", () => {
    const { json, manifest } = run({
      resourceType: "Observation",
      status: "final",
      _status: { id: "zz1", extension: [REASON] },
    });
    expect(manifest.filter((m) => m.disposition === "blocked")).toEqual([]);
    expect(JSON.parse(json)).toMatchObject({ _status: { extension: [REASON] } });
    expect(json).not.toContain("zz1");
  });

  it("on a complex element, and not counted as an unexamined position", () => {
    const resource = {
      resourceType: "Observation",
      status: "final",
      valueSampledData: { origin: { extension: [REASON] }, period: 1, dimensions: 1 },
    };
    const { resource: parsed } = parseResource(JSON.stringify(resource));
    const { unexaminedResiduals } = deidentifyFhir(parsed, OPTIONS);
    const loci = unexaminedResiduals.map((r) => r.locus);
    expect(loci.filter((locus) => locus.includes("origin"))).toEqual([]);
  });

  it("with transform labels, a resource whose only extra is a kept reason is not labeled", () => {
    const labeled = (resource: unknown) =>
      JSON.parse(run(resource, { transformLabels: true }).json) as { meta?: unknown };
    expect(
      labeled({ resourceType: "Observation", status: "final", _status: { extension: [REASON] } })
        .meta,
    ).toBeUndefined();
    const mixed = { extension: [REASON, { url: "http://example.org/zz", valueString: "ZZFREE" }] };
    expect(
      labeled({ resourceType: "Observation", status: "final", _status: mixed }).meta,
    ).toBeDefined();
  });

  it("in either order, and is not counted as an unexamined position", () => {
    const resource = {
      resourceType: "Coverage",
      _status: { extension: [{ valueCode: "unknown", url: URL }] },
      beneficiary: { reference: "Patient/zz1" },
      payor: [{ reference: "Organization/zz2" }],
    };
    const { resource: parsed } = parseResource(JSON.stringify(resource));
    const { manifest, unexaminedResiduals } = deidentifyFhir(parsed, OPTIONS);
    expect(manifest.filter((m) => m.disposition === "blocked")).toEqual([]);
    expect(unexaminedResiduals.map((r) => r.locus)).toEqual([]);
  });

  it("on a Patient, with and without keepPatientAnimal", () => {
    const resource = { resourceType: "Patient", extension: [REASON], gender: "unknown" };
    for (const keepPatientAnimal of [false, true]) {
      const { json, manifest } = run(resource, { keepPatientAnimal });
      expect(manifest.filter((m) => m.disposition === "blocked")).toEqual([]);
      expect(JSON.parse(json)).toMatchObject({ extension: [REASON] });
    }
  });

  it("in the output a transform-labeled pass wrote, when that output is passed again", () => {
    const first = deidentifyFhirJson(
      JSON.stringify({ resourceType: "Condition", subject: { display: "ZZPATIENTNAME" } }),
      { ...OPTIONS, transformLabels: true },
    );
    expect(first.json).toContain(URL);
    expect(blockedLoci(JSON.parse(first.json))).toEqual([]);
  });
});

describe("every other extension shape stays blocked", () => {
  const onEndpoint = (ext: unknown) => ({
    resourceType: "MessageHeader",
    eventCoding: { code: "A01" },
    source: { _endpoint: { extension: [ext] } },
  });
  const onElement = (ext: unknown) => ({
    resourceType: "Observation",
    status: "final",
    extension: [ext],
  });

  it.each([
    ["a free-text value", { url: URL, valueString: "ZZFREETEXT" }],
    ["a code outside the R4 set", { url: URL, valueCode: "ZZSMITH" }],
    ["a code beside a free-text key", { url: URL, valueCode: "unknown", note: "ZZFREETEXT" }],
    ["a code beside a second value", { url: URL, valueCode: "unknown", valueString: "ZZFREE" }],
    ["a code beside a nested extension", { url: URL, valueCode: "unknown", extension: [REASON] }],
    ["a code beside an element id", { id: "zz1", url: URL, valueCode: "unknown" }],
    ["a look-alike url", { url: `${URL}/`, valueCode: "unknown" }],
    ["another extension's url", { url: "http://example.org/zz", valueCode: "unknown" }],
    ["a code that is not a string", { url: URL, valueCode: 7 }],
    ["a code with a free-text key in place of the url", { valueCode: "unknown", note: "ZZFREE" }],
  ])("%s, on a primitive's _-sibling and on an element", (_name, ext) => {
    const before = JSON.stringify(ext);
    for (const resource of [onEndpoint(ext), onElement(ext)]) {
      const { json, manifest } = run(resource);
      expect(manifest.some((m) => m.disposition === "blocked")).toBe(true);
      expect(json).not.toContain("ZZFREE");
      expect(json).not.toContain("ZZSMITH");
      expect(json).not.toContain('"valueCode"');
    }
    expect(JSON.stringify(ext)).toBe(before);
  });

  it("with a free-text key in place of the code", () => {
    const ext = { url: URL, note: "ZZFREETEXT" };
    for (const resource of [onEndpoint(ext), onElement(ext)]) {
      const { json, manifest } = run(resource);
      expect(manifest.some((m) => m.disposition === "blocked")).toBe(true);
      expect(json).not.toContain("ZZFREETEXT");
    }
  });

  it("written as one object where R4 puts a list", () => {
    for (const ext of [REASON, { url: URL, valueString: "ZZFREETEXT" }]) {
      const { json, manifest } = run({
        resourceType: "Observation",
        status: "final",
        extension: ext,
      });
      expect(manifest.map((m) => [m.locus, m.disposition])[0]?.[1]).toBe("blocked");
      expect(json).not.toContain("ZZFREETEXT");
      expect(json).not.toContain('"valueCode"');
    }
  });

  it("on the _-sibling of an element's own id, which the pass replaces", () => {
    const { json, manifest } = run({
      resourceType: "Observation",
      status: "final",
      code: { id: "zz1", _id: { extension: [REASON] }, text: "zz" },
    });
    expect(manifest.map((m) => [m.locus, m.disposition])).toContainEqual([
      "Observation.code._id.extension[0]",
      "blocked",
    ]);
    expect(json).not.toContain(URL);
  });

  it("with metadata on its code", () => {
    const ext = { url: URL, valueCode: "unknown", _valueCode: { id: "zz1" } };
    expect(blockedLoci(onElement(ext)).length).toBeGreaterThan(0);
    expect(run(onElement(ext)).json).not.toContain('"valueCode"');
  });

  it("in a modifier extension and nested in another extension", () => {
    const modifier = {
      resourceType: "Observation",
      status: "final",
      modifierExtension: [REASON],
    };
    expect(blockedLoci(modifier)).toEqual(["Observation.modifierExtension[0].valueCode"]);
    const nested = onElement({ url: "http://example.org/zz", extension: [REASON] });
    expect(blockedLoci(nested)).toEqual(["Observation.extension[0].extension[0].valueCode"]);
  });

  it("on a primitive whose value the pass replaces", () => {
    const resource = {
      resourceType: "Patient",
      birthDate: "1980-04-02",
      _birthDate: { extension: [REASON] },
    };
    const { json, manifest } = run(resource);
    expect(manifest.map((m) => m.locus)).toContain("Patient._birthDate.extension[0]");
    expect(json).not.toContain(URL);
  });
});
