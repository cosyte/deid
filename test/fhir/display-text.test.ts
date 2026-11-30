/**
 * **FHIR R4: the display text beside a code is removed, and the code is kept.**
 *
 * A `Coding.display` and a `CodeableConcept.text` are typed by a person or copied from a local code
 * list, so either can carry a name, a date or a place. Both used to be kept: a `Coding.display` as a
 * coded term, and a `CodeableConcept.text` handed through and only counted. Now each one is removed
 * wherever R4 types one (a resource, a backbone, a datatype, a contained resource, a Bundle entry, an
 * identifier's type, `meta.tag`), with a `DEID_DISPLAY_TEXT_REMOVED` row that carries no value, and
 * the `system` and `code` beside it are kept. `keepDisplayText` keeps them under a policy that does
 * not claim the `safe-harbor` label, each recorded `DEID_DISPLAY_TEXT_RETAINED`. The adapter checks
 * its own output and refuses to return one it left behind.
 *
 * Every value is synthetic and built here.
 */

import { complex, list, primitive } from "@cosyte/fhir";
import { describe, expect, it } from "vitest";

import {
  createDeidContext,
  DeidError,
  DEID_DISPOSITION_CODES,
  defineDeidPolicy,
  FATAL_CODES,
  LIMITED_DATA_SET_PROFILE,
  profileOptions,
  SAFE_HARBOR_PROFILE,
} from "../../src/index.js";
import {
  deidentifyFhirJson,
  extractFhirLoci,
  FHIR_PATIENT_ANIMAL_URL,
  type FhirDeidOptions,
} from "../../src/fhir/index.js";
import { assertNoFhirDisplayText } from "../../src/fhir/display-text.js";
import { readFhir } from "../_helpers/peers.js";

const ctx = createDeidContext({ key: "fhir-display-text-synthetic-key", patientId: "p" });

/** Plainly fake display text, each a name, a date or a place a person might type. */
const PLANTED = {
  codeDisplay: "ZZDISPLAY Zzdisplayname 19000101",
  codeText: "ZZCODETEXT seen by Zzdisplaydoc",
  componentText: "ZZCOMPONENTTEXT Zzplace Clinic",
  valueDisplay: "ZZVALUEDISPLAY Zzdisplayname",
  classDisplay: "ZZCLASSDISPLAY ward of Zzdisplaydoc",
  containedText: "ZZCONTAINEDTEXT Zzdisplayname",
  entryDisplay: "ZZENTRYDISPLAY 19000102",
  identifierTypeText: "ZZIDTYPETEXT Zzdisplayname",
  tagDisplay: "ZZTAGDISPLAY Zzdisplaydoc",
} as const;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** A coding with a plainly fake code in a plainly fake system. */
function coding(code: string, display: string): Json {
  return { system: "http://example.org/zz-codes", code, display };
}

/** A Bundle that nests display text at every depth R4 allows it. */
function bundle(): Json {
  return {
    resourceType: "Bundle",
    type: "collection",
    entry: [
      {
        fullUrl: "urn:uuid:00000000-0000-4000-8000-000000000001",
        resource: {
          resourceType: "Observation",
          meta: { tag: [coding("ZZTAG", PLANTED.tagDisplay)] },
          status: "final",
          contained: [
            {
              resourceType: "Condition",
              id: "zz-c1",
              subject: { reference: "Patient/zz-p1" },
              code: { text: PLANTED.containedText },
            },
          ],
          identifier: [{ type: { text: PLANTED.identifierTypeText }, value: "ZZOBS-1" }],
          code: { coding: [coding("ZZ-1", PLANTED.codeDisplay)], text: PLANTED.codeText },
          component: [
            {
              code: { coding: [coding("ZZ-2", "ZZSYNTH")], text: PLANTED.componentText },
              valueCodeableConcept: { coding: [coding("ZZ-3", PLANTED.valueDisplay)] },
            },
          ],
        },
      },
      {
        fullUrl: "urn:uuid:00000000-0000-4000-8000-000000000002",
        resource: {
          resourceType: "Encounter",
          status: "finished",
          class: coding("AMB", PLANTED.classDisplay),
          type: [{ coding: [coding("ZZ-4", PLANTED.entryDisplay)] }],
        },
      },
    ],
  };
}

/** Run the JSON entry point. */
function run(input: Json, options: FhirDeidOptions = {}): ReturnType<typeof deidentifyFhirJson> {
  return deidentifyFhirJson(JSON.stringify(input), { context: ctx, ...options });
}

const RESEARCH = defineDeidPolicy({ name: "synthetic-display-text-research" });

describe("every Coding.display and CodeableConcept.text is removed, and every code kept", () => {
  it.each([
    ["the default", {}],
    ["Safe Harbor", profileOptions(SAFE_HARBOR_PROFILE, ctx)],
    ["the Limited Data Set", profileOptions(LIMITED_DATA_SET_PROFILE, ctx)],
  ])("under %s, no planted text reaches the output", (_name, options) => {
    const { json, manifest, unexaminedResiduals } = run(bundle(), options);
    for (const planted of Object.values(PLANTED)) expect(json).not.toContain(planted);
    for (const code of ["ZZ-1", "ZZ-2", "ZZ-3", "ZZ-4", "AMB", "ZZTAG"]) {
      expect(json).toContain(`"code":"${code}"`);
    }
    expect(json).toContain('"system":"http://example.org/zz-codes"');
    const audit = JSON.stringify({ manifest, unexaminedResiduals });
    for (const planted of Object.values(PLANTED)) expect(audit).not.toContain(planted);
  });

  it("records one removed row per position, coded DEID_DISPLAY_TEXT_REMOVED", () => {
    const { manifest } = run(bundle());
    const rows = manifest.filter(
      (m) => m.code === DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_REMOVED,
    );
    expect(rows.map((m) => m.locus)).toEqual([
      "Bundle.entry[0].resource.meta.tag[0].display",
      "Bundle.entry[0].resource.contained[0].code.text",
      "Bundle.entry[0].resource.identifier[0].type.text",
      "Bundle.entry[0].resource.code.coding[0].display",
      "Bundle.entry[0].resource.code.text",
      "Bundle.entry[0].resource.component[0].code.coding[0].display",
      "Bundle.entry[0].resource.component[0].code.text",
      "Bundle.entry[0].resource.component[0].valueCodeableConcept.coding[0].display",
      "Bundle.entry[1].resource.class.display",
      "Bundle.entry[1].resource.type[0].coding[0].display",
    ]);
    for (const row of rows) {
      expect(row).toMatchObject({
        category: "OTHER_UNIQUE_ID",
        transform: "redact",
        disposition: "removed",
        reidentificationCode: false,
      });
    }
  });

  it("removes a display beside a code on a resource given alone", () => {
    const { json } = run({
      resourceType: "Observation",
      status: "final",
      code: { coding: [coding("ZZ-1", PLANTED.codeDisplay)] },
    });
    expect(json).not.toContain(PLANTED.codeDisplay);
    expect(json).toContain('"code":"ZZ-1"');
  });

  it("still blocks a Reference.display, which is a person label, not display text", () => {
    const { json, manifest } = run(
      {
        resourceType: "Observation",
        status: "final",
        code: { coding: [coding("ZZ-1", "ZZSYNTH")] },
        subject: { display: PLANTED.codeDisplay },
      },
      { policy: RESEARCH, keepDisplayText: true },
    );
    expect(json).not.toContain(PLANTED.codeDisplay);
    expect(manifest.find((m) => m.locus === "Observation.subject.display")?.code).toBe(
      DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED,
    );
  });
});

describe("keepDisplayText keeps them, under a policy that does not claim the label", () => {
  it("keeps every one as it arrived and records each keep", () => {
    const { json, manifest } = run(bundle(), { policy: RESEARCH, keepDisplayText: true });
    for (const planted of Object.values(PLANTED)) expect(json).toContain(planted);
    const kept = manifest.filter(
      (m) => m.code === DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_RETAINED,
    );
    expect(kept).toHaveLength(10);
    expect(kept.every((m) => m.disposition === "retained" && m.transform === "retain")).toBe(true);
    expect(JSON.stringify(manifest)).not.toContain("ZZDISPLAY");
  });

  it("is refused under a policy named safe-harbor", () => {
    let thrown: unknown;
    try {
      run(bundle(), { keepDisplayText: true });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(DeidError);
    expect((thrown as DeidError).code).toBe(FATAL_CODES.DEID_POLICY_INVALID);
  });

  it("is off by default and when false", () => {
    const { json } = run(bundle(), { policy: RESEARCH, keepDisplayText: false });
    for (const planted of Object.values(PLANTED)) expect(json).not.toContain(planted);
  });
});

describe("an animal patient's kept codes lose their display too", () => {
  const animal: Json = {
    resourceType: "Patient",
    extension: [
      {
        url: FHIR_PATIENT_ANIMAL_URL,
        extension: [
          {
            url: "species",
            valueCodeableConcept: { coding: [coding("ZZ-DOG", PLANTED.valueDisplay)] },
          },
        ],
      },
    ],
  };

  it("removes the display and keeps the code", () => {
    const { json, manifest } = run(animal, { keepPatientAnimal: true });
    expect(json).not.toContain(PLANTED.valueDisplay);
    expect(json).toContain('"code":"ZZ-DOG"');
    expect(manifest.map((m) => m.code)).toContain(DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_REMOVED);
  });

  it("keeps it on the caller's opt-in", () => {
    const { json } = run(animal, {
      keepPatientAnimal: true,
      keepDisplayText: true,
      policy: RESEARCH,
    });
    expect(json).toContain(PLANTED.valueDisplay);
  });
});

describe("the extractor and the output check", () => {
  it("names each one as a display-text locus that carries no value", () => {
    const resource = readFhir(JSON.stringify(bundle()));
    const display = extractFhirLoci(resource).loci.filter((l) => l.displayText === true);
    expect(display).toHaveLength(10);
    expect(display.every((l) => l.value === "")).toBe(true);
  });

  it("refuses a resource that still holds one, naming no value", () => {
    const resource = readFhir(JSON.stringify(bundle()));
    let thrown: unknown;
    try {
      assertNoFhirDisplayText(resource);
    } catch (err) {
      thrown = err;
    }
    expect((thrown as DeidError).code).toBe(FATAL_CODES.DEID_OUTPUT_INVALID);
    for (const planted of Object.values(PLANTED)) {
      expect((thrown as DeidError).message).not.toContain(planted);
    }
  });

  it("passes over the run's own transform label, and nothing else in meta.security", () => {
    const label = complex([
      {
        name: "system",
        value: primitive("http://terminology.hl7.org/CodeSystem/v3-ObservationValue"),
      },
      { name: "code", value: primitive("REDACTED") },
      { name: "display", value: primitive("redacted") },
    ]);
    const withLabel = (security: ReturnType<typeof complex>): ReturnType<typeof complex> =>
      complex([
        { name: "resourceType", value: primitive("Observation") },
        { name: "meta", value: complex([{ name: "security", value: list([security]) }]) },
      ]);
    expect(() => {
      assertNoFhirDisplayText(withLabel(label));
    }).not.toThrow();
    const other = complex([
      { name: "code", value: primitive("ZZ") },
      { name: "display", value: primitive(PLANTED.tagDisplay) },
    ]);
    expect(() => {
      assertNoFhirDisplayText(withLabel(other));
    }).toThrow(DeidError);
  });

  it("reads any shape at a display or a text, and an empty one with metadata, as text", () => {
    const observation = (code: ReturnType<typeof complex>): ReturnType<typeof complex> =>
      complex([
        { name: "resourceType", value: primitive("Observation") },
        { name: "code", value: code },
      ]);
    const shapes = [
      complex([{ name: "text", value: complex([{ name: "id", value: primitive("zz") }]) }]),
      complex([{ name: "text", value: primitive("", { id: "zz-text" }) }]),
      complex([
        {
          name: "text",
          value: primitive("", {
            extension: [complex([{ name: "url", value: primitive("http://example.org/zz") }])],
          }),
        },
      ]),
    ];
    for (const code of shapes) {
      expect(() => {
        assertNoFhirDisplayText(observation(code));
      }).toThrow(DeidError);
    }
    expect(() => {
      assertNoFhirDisplayText(observation(complex([{ name: "text", value: primitive("") }])));
    }).not.toThrow();
  });

  it("does not take a three-part coding with no system for the run's own label", () => {
    const lookalike = complex([
      { name: "version", value: primitive("zz") },
      { name: "code", value: primitive("REDACTED") },
      { name: "display", value: primitive("redacted") },
    ]);
    const resource = complex([
      { name: "resourceType", value: primitive("Observation") },
      { name: "meta", value: complex([{ name: "security", value: list([lookalike]) }]) },
    ]);
    expect(() => {
      assertNoFhirDisplayText(resource);
    }).toThrow(DeidError);
  });

  it("returns output under transformLabels, whose label keeps its published display", () => {
    const { json } = run(bundle(), { transformLabels: true });
    expect(json).toContain('"display":"redacted"');
    for (const planted of Object.values(PLANTED)) expect(json).not.toContain(planted);
  });
});

describe("what the output check reads", () => {
  const resource = (props: Parameters<typeof complex>[0]): ReturnType<typeof complex> =>
    complex([{ name: "resourceType", value: primitive("Observation") }, ...props]);
  const coding = (parts: Record<string, string>): ReturnType<typeof complex> =>
    complex(Object.entries(parts).map(([name, value]) => ({ name, value: primitive(value) })));
  const LABEL = {
    system: "http://terminology.hl7.org/CodeSystem/v3-ObservationValue",
    code: "REDACTED",
    display: "redacted",
  };
  const refuses = (node: ReturnType<typeof complex>): boolean => {
    try {
      assertNoFhirDisplayText(node);
      return false;
    } catch (err) {
      return err instanceof DeidError;
    }
  };
  const security = (c: ReturnType<typeof complex>) =>
    resource([{ name: "meta", value: complex([{ name: "security", value: list([c]) }]) }]);

  it("passes over the label only when it is exactly the run's own, and only in meta.security", () => {
    expect(refuses(security(coding(LABEL)))).toBe(false);
    expect(refuses(security(coding({ ...LABEL, version: "zz" })))).toBe(true);
    expect(refuses(security(coding({ ...LABEL, system: "http://example.org/zz" })))).toBe(true);
    expect(refuses(security(coding({ ...LABEL, code: "ZZ" })))).toBe(true);
    expect(refuses(security(coding({ ...LABEL, display: "ZZ" })))).toBe(true);
    const tag = resource([
      { name: "meta", value: complex([{ name: "tag", value: list([coding(LABEL)]) }]) },
    ]);
    expect(refuses(tag)).toBe(true);
  });

  it("finds one in any item of a list, and in an extension or a modifier extension", () => {
    const concept = (display: string) =>
      complex([
        { name: "coding", value: list([coding({ code: "A" }), coding({ code: "B", display })]) },
      ]);
    expect(refuses(resource([{ name: "code", value: concept("ZZ") }]))).toBe(true);
    for (const name of ["extension", "modifierExtension"]) {
      const ext = complex([
        { name: "url", value: primitive("http://example.org/zz") },
        { name: "valueCoding", value: coding({ code: "A", display: "ZZ" }) },
      ]);
      expect(refuses(resource([{ name, value: list([ext]) }]))).toBe(true);
    }
  });

  it("finds one in a contained resource of a type R4 does not define, by what every resource carries", () => {
    const unknown = complex([
      { name: "resourceType", value: primitive("ZzNotAResource") },
      {
        name: "extension",
        value: list([
          complex([
            { name: "url", value: primitive("http://example.org/zz") },
            { name: "valueCoding", value: coding({ code: "A", display: "ZZ" }) },
          ]),
        ]),
      },
    ]);
    expect(refuses(resource([{ name: "contained", value: list([unknown]) }]))).toBe(true);
  });

  it("reads a primitive where R4 puts a structure as holding none", () => {
    expect(refuses(resource([{ name: "code", value: primitive("ZZ") }]))).toBe(false);
  });

  it("says what was found and that nothing is returned, naming no value", () => {
    let thrown: unknown;
    try {
      assertNoFhirDisplayText(security(coding({ code: "ZZ", display: "ZZ" })));
    } catch (err) {
      thrown = err;
    }
    expect((thrown as DeidError).message).toBe(
      "a Coding.display or CodeableConcept.text was found in this run's output after the pass " +
        "removed every one it reached; no de-identified resource is returned for output that still " +
        "holds that free text",
    );
  });
});

describe("what the extractor decides, and what it leaves", () => {
  it("does not count a kept display as an unexamined position", () => {
    const { unexaminedResiduals } = run(bundle(), { policy: RESEARCH, keepDisplayText: true });
    const loci = unexaminedResiduals.map((r) => r.locus);
    expect(loci.filter((l) => l.endsWith(".display") || l.endsWith(".text"))).toEqual([]);
  });

  it("keeps a terminology resource's own display, as a decided position", () => {
    const { json, manifest, unexaminedResiduals } = run({
      resourceType: "CodeSystem",
      status: "active",
      content: "complete",
      concept: [{ code: "ZZ-1", display: "ZZTERM" }],
    });
    expect(json).toContain('"display":"ZZTERM"');
    expect(manifest.map((m) => m.locus)).not.toContain("CodeSystem.concept[0].display");
    expect(unexaminedResiduals.map((r) => r.locus)).not.toContain("CodeSystem.concept[0].display");
  });

  it("gives a display with no code or system beside it one row, the block", () => {
    const { manifest } = run({
      resourceType: "Observation",
      status: "final",
      code: { coding: [{ display: PLANTED.codeDisplay }] },
    });
    expect(
      manifest.filter((m) => m.locus === "Observation.code.coding[0].display").map((m) => m.code),
    ).toEqual([DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED]);
  });
});
