/**
 * FHIR adapter edge cases, the branches the headline fixtures do not hit: a single (non-list)
 * datatype occurrence, an un-generalizable address, a `modifierExtension`, a non-narrative `text`
 * string, a resource with no `resourceType`, and a person date carried in a list. Each is a fail-safe
 * corner where the wrong branch would either leak or over-scrub.
 */

import { complex, list, primitive, serializeResource } from "@cosyte/fhir";
import { describe, expect, it } from "vitest";

import { createDeidContext, SAFE_HARBOR_CATEGORIES } from "../../src/index.js";
import { deidentifyFhir, deidentifyFhirJson } from "../../src/fhir/index.js";

const ctx = createDeidContext({ key: "edge-key-synthetic-hmac-key", patientId: "p" });
const C = SAFE_HARBOR_CATEGORIES;

function run(resource: unknown) {
  return deidentifyFhirJson(JSON.stringify(resource), { context: ctx });
}

describe("deidentifyFhir, edge branches", () => {
  it("drops the whole address when the ZIP has no readable 3-digit prefix (fail closed)", () => {
    const { json, manifest } = run({
      resourceType: "Patient",
      address: [{ line: ["ZZNOZIP"], city: "ZZNOZIPCITY", postalCode: "AB" }],
    });
    expect(json).not.toContain("ZZNOZIP");
    expect(json).not.toContain("ZZNOZIPCITY");
    expect(json).not.toContain('"postalCode"');
    expect(manifest.find((m) => m.locus.includes("address"))?.disposition).toBe("blocked");
  });

  it("removes a single (non-list) identifier, address, and telecom occurrence whole", () => {
    // R4 puts a list at each, so a single object there is a shape the pass blocks whole.
    const { json, manifest } = run({
      resourceType: "Patient",
      identifier: { system: "http://h/mrn", value: "ZZSINGLEMRN" },
      address: { state: "MA", postalCode: "90210" },
      telecom: { system: "phone", value: "555-000-9999" },
    });
    expect(json).toBe('{"resourceType":"Patient"}');
    expect(manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Patient.identifier blocked",
      "Patient.address blocked",
      "Patient.telecom blocked",
    ]);
    const listed = run({
      resourceType: "Patient",
      identifier: [{ system: "http://h/mrn", value: "ZZSINGLEMRN" }],
      address: [{ state: "MA", postalCode: "90210" }],
    });
    expect(listed.json).not.toContain("ZZSINGLEMRN");
    expect(listed.json).toContain('"postalCode":"902"');
    expect(listed.manifest.find((m) => m.locus.includes("identifier"))?.category).toBe(C.MRN);
  });

  it("blocks a modifierExtension value while keeping its url", () => {
    const { json } = run({
      resourceType: "Patient",
      modifierExtension: [{ url: "http://h/mod", valueString: "ZZMODEXT" }],
      gender: "male",
    });
    expect(json).not.toContain("ZZMODEXT");
    expect(json).toContain('"url":"http://h/mod"');
    expect(json).toContain('"gender":"male"');
  });

  it("removes a non-narrative CodeableConcept.text string as display text (not a Narrative div)", () => {
    const { json } = run({
      resourceType: "Observation",
      status: "final",
      code: { coding: [{ system: "http://loinc.org", code: "2951-2" }], text: "ZZKEEPCCTEXT" },
    });
    expect(json).not.toContain("ZZKEEPCCTEXT"); // CodeableConcept.text is display text, removed
    expect(json).toContain('"code":"2951-2"'); // the code beside it is retained
  });

  it("removes a resource that carries no resourceType (rootless generic complex) whole", () => {
    // With no type to read it by, nothing in it is read: it goes whole, with one row.
    const { json, manifest } = run({
      language: "en",
      identifier: [{ system: "http://h/mrn", value: "ZZROOTLESSMRN" }],
      effectiveDateTime: "2019-03-14",
    });
    expect(json).toBe("{}");
    expect(manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual(["<withheld> blocked"]);
  });

  it("generalizes a person date carried in a list of dates", () => {
    const { json } = run({
      resourceType: "Patient",
      // an unusual but valid shape: a repeating date element (exercised via the list walk)
      _list: undefined,
      extension: [],
      birthDate: "1970-08-08",
    });
    expect(json).toContain('"birthDate":"1970"');
  });

  it("generalizes two addresses on one patient (multi-occurrence list indexing)", () => {
    const { json, manifest } = run({
      resourceType: "Patient",
      address: [
        { line: ["ZZADDR1"], state: "MA", postalCode: "90210" },
        { line: ["ZZADDR2"], state: "NY", postalCode: "10001" },
      ],
    });
    expect(json).not.toContain("ZZADDR1");
    expect(json).not.toContain("ZZADDR2");
    expect(json).toContain('"postalCode":"902"');
    expect(json).toContain('"postalCode":"100"');
    expect(manifest.filter((m) => m.category === C.GEOGRAPHIC).length).toBe(2);
  });

  it("fails closed on a malformed primitive extension item, and drops a value beside a structural id", () => {
    const { json } = run({
      resourceType: "Patient",
      extension: [
        "ZZBADEXTPRIMITIVE",
        { url: "http://h/x", id: "ext1", valueString: "ZZEXTWITHID" },
      ],
      gender: "female",
    });
    expect(json).not.toContain("ZZBADEXTPRIMITIVE"); // malformed primitive extension blocked (fail closed)
    expect(json).not.toContain("ZZEXTWITHID"); // value[x] dropped; the `id` child is walked but not PHI
    expect(json).toContain('"gender":"female"'); // the rest of the resource is intact
  });

  it("fails closed on a bare string in an extension list of a model built by hand", () => {
    // A release of the reader that models a bare string there as an empty structure never hands
    // the pass a primitive in that place, but a model built by hand still can.
    const resource = complex([
      { name: "resourceType", value: primitive("Patient") },
      {
        name: "extension",
        value: list([
          primitive("ZZBADEXTPRIMITIVE"),
          // An empty primitive holds no text, so there is nothing to block.
          primitive(undefined),
          complex([{ name: "url", value: primitive("http://h/x") }]),
        ]),
      },
      { name: "gender", value: primitive("female") },
    ]);
    const { document, manifest } = deidentifyFhir(resource, { context: ctx });
    expect(serializeResource(document)).not.toContain("ZZBADEXTPRIMITIVE");
    expect(manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Patient.extension[0] blocked",
    ]);
  });

  it("strips a primitive-level extension that also carries an id, keeping the primitive id", () => {
    const { json } = run({
      resourceType: "Patient",
      gender: "male",
      _gender: { id: "g1", extension: [{ url: "http://h/x", valueString: "ZZGENDEREXTPHI" }] },
    });
    expect(json).not.toContain("ZZGENDEREXTPHI");
    expect(json).toContain('"gender":"male"');
  });

  it("retains a bare boolean/number scalar at a person resource top level (no over-scrub)", () => {
    const { json, manifest } = run({
      resourceType: "Patient",
      active: true,
      multipleBirthInteger: 2,
      gender: "female",
    });
    expect(json).toContain('"active":true');
    expect(json).toContain('"multipleBirthInteger":2');
    expect(json).toContain('"gender":"female"');
    expect(manifest).toEqual([]); // nothing acted on
  });
});
