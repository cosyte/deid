/**
 * **FHIR: the mirror gate on the widened sweep.**
 *
 * Reaching further into a graph is only half a change, and it is the safe-looking half. The sweep now
 * visits every resource in the document rather than the four person types, so a rule that mis-typed a
 * clinical or administrative value as a name or an address would destroy a dose, a unit, a status or a
 * facility's own identity in data a consumer has already released, and no re-run recalls a release.
 *
 * So this suite asserts the other direction: a document carrying **none** of the newly-swept elements
 * comes out of the pass **byte for byte** as it went in, with an empty manifest and an unchanged
 * residual inventory. Byte identity is the assertion deliberately, because "the values I remembered to
 * check are still there" is exactly the shape of test that misses the one nobody listed.
 *
 * The suite would be worthless if the sweep never ran, so the last case is the non-vacuity control:
 * the same document with one `HumanName` added does change, and changes only there.
 *
 * The pass also removes the display text beside every code by default, which is a separate rule with
 * its own tests (`./display-text.test.ts`). So this suite runs under a policy with the Safe Harbor
 * transforms and a distinct name, with `keepDisplayText` set, and sets the rows recording those keeps
 * aside as it sets the logical-id rows aside: what it measures is the sweep alone.
 *
 * Every value is a synthetic sentinel or a published code.
 */

import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";
import { serializeResource } from "@cosyte/fhir";

import {
  createDeidContext,
  DEID_DISPOSITION_CODES,
  defineDeidPolicy,
  profileOptions,
  SAFE_HARBOR_PROFILE,
  SAFE_HARBOR_CATEGORIES,
} from "../../src/index.js";
import { deidentifyFhir } from "../../src/fhir/index.js";
import { readFhir } from "../_helpers/peers.js";

const ctx = createDeidContext({
  key: "over-scrub-key-synthetic-hmac-key",
  patientId: "p-over-scrub",
});
/** The Safe Harbor transforms under a distinct name, so the display text can be kept and set aside. */
const KEEPS_DISPLAY_TEXT = defineDeidPolicy({ name: "synthetic-sweep-keeps-display-text" });
const options = (): ReturnType<typeof profileOptions> & { readonly keepDisplayText: true } => ({
  ...profileOptions(SAFE_HARBOR_PROFILE, ctx),
  policy: KEEPS_DISPLAY_TEXT,
  keepDisplayText: true,
});

/** The same compact fingerprint the cross-format corpus uses; it carries nothing of the document. */
const digest = (wire: string): string =>
  createHash("sha256").update(wire, "utf8").digest("hex").slice(0, 32);

/**
 * A graph of NON-person resources built entirely from the values the widened sweep must not touch: an
 * organisation's own `name` (a plain string, not a `HumanName`), a `Coding.display`, an `Observation`
 * code, value, unit and status, `Reference.reference` wiring, and every resource's logical `id`. It
 * deliberately carries no date, no identifier, no narrative and no extension either, so the expected
 * outcome is the strongest one available: nothing at all happens to it.
 */
const OVER_SCRUB_GRAPH = {
  resourceType: "Bundle",
  type: "collection",
  entry: [
    {
      fullUrl: "urn:uuid:organization-9",
      resource: {
        resourceType: "Organization",
        id: "org9",
        active: true,
        name: "ZZORGOWNNAME",
        alias: ["ZZORGALIAS"],
        type: [
          {
            coding: [
              {
                system: "http://terminology.hl7.org/CodeSystem/organization-type",
                code: "prov",
                display: "ZZORGTYPEDISPLAY",
              },
            ],
          },
        ],
        telecom: [{ system: "phone", value: "555-000-8881", use: "work" }],
        partOf: { reference: "Organization/org8" },
      },
    },
    {
      fullUrl: "urn:uuid:location-9",
      resource: {
        resourceType: "Location",
        id: "loc9",
        status: "active",
        name: "ZZLOCNAME",
        // A hospital: a facility type is what keeps a position, a physical type alone never does.
        type: [
          {
            coding: [
              {
                system: "http://terminology.hl7.org/CodeSystem/v3-RoleCode",
                code: "HOSP",
                display: "Hospital",
              },
            ],
          },
        ],
        physicalType: {
          coding: [
            {
              system: "http://terminology.hl7.org/CodeSystem/location-physical-type",
              code: "bu",
              display: "Building",
            },
          ],
        },
        position: { longitude: -71.1, latitude: 42.3 },
        managingOrganization: { reference: "Organization/org9" },
      },
    },
    {
      fullUrl: "urn:uuid:observation-9",
      resource: {
        resourceType: "Observation",
        id: "obs9",
        status: "final",
        code: {
          coding: [
            {
              // An element id: replaced like a logical id, so the comparison below takes it out.
              id: "coding-sodium",
              system: "http://loinc.org",
              code: "2951-2",
              display: "Sodium [Moles/volume] in Serum or Plasma",
            },
          ],
        },
        valueQuantity: {
          value: 140,
          unit: "mmol/L",
          system: "http://unitsofmeasure.org",
          code: "mmol/L",
        },
        referenceRange: [{ low: { value: 135, unit: "mmol/L" } }],
        subject: { reference: "Patient/pat9" },
      },
    },
  ],
};

/**
 * The positions that carry an id: a resource's own `id`, an element's own `id` (the one on the
 * Observation's coding below), a `fullUrl` and a `reference`. The pass replaces every id there with a
 * stand-in, the same one for the same id, so the wiring survives with new ids in it. That is a rule of
 * its own (`resource-ids.test.ts`, `element-ids.test.ts`), not the sweep this suite fences, so the
 * comparisons below take those positions out of both sides and assert the rest is byte-identical.
 */
const LINK_KEYS: ReadonlySet<string> = new Set(["id", "fullUrl", "reference"]);

/** Serialized JSON with every id position removed, for comparing everything else. */
function withoutLinks(wire: string): string {
  return JSON.stringify(JSON.parse(wire), (key: string, value: unknown) =>
    LINK_KEYS.has(key) ? undefined : value,
  );
}

function pass(graph: unknown): {
  before: string;
  after: string;
  manifest: readonly { locus: string; category: string }[];
  idRows: readonly { locus: string; code: string }[];
  residuals: string[];
} {
  const raw = JSON.stringify(graph);
  const resource = readFhir(raw);
  const { document, manifest, unexaminedResiduals } = deidentifyFhir(resource, options());
  const substituted = (m: { code: string }): boolean =>
    m.code === DEID_DISPOSITION_CODES.DEID_IDENTIFIER_SUBSTITUTED;
  const keptDisplay = (m: { code: string }): boolean =>
    m.code === DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_RETAINED;
  return {
    before: withoutLinks(serializeResource(resource)),
    after: withoutLinks(serializeResource(document)),
    manifest: manifest.filter((m) => !substituted(m) && !keptDisplay(m)),
    idRows: manifest.filter(substituted),
    residuals: unexaminedResiduals.map((r) => r.locus),
  };
}

describe("the widened sweep changes nothing about a document that carries none of it", () => {
  const run = pass(OVER_SCRUB_GRAPH);

  it("the transformed document is byte-identical to the document that went in", () => {
    // Every position but the logical ids (see `withoutLinks`), which have their own rule.
    expect(run.after).toBe(run.before);
  });

  it("the logical ids are replaced, and the wiring between them still resolves", () => {
    const resource = readFhir(JSON.stringify(OVER_SCRUB_GRAPH));
    const out = JSON.parse(serializeResource(deidentifyFhir(resource, options()).document)) as {
      entry: { fullUrl: string; resource: Record<string, unknown> }[];
    };
    const [org, loc, obs] = out.entry.map((e) => e.resource);
    expect(org?.["id"]).toBe("2");
    expect(loc?.["managingOrganization"]).toEqual({
      reference: `Organization/${String(org?.["id"])}`,
    });
    expect(obs?.["subject"]).toEqual({ reference: "Patient/8" });
    expect(run.idRows.map((m) => m.locus)).toEqual([
      "Bundle.entry[0].fullUrl",
      "Bundle.entry[0].resource.id",
      "Bundle.entry[0].resource.partOf.reference",
      "Bundle.entry[1].fullUrl",
      "Bundle.entry[1].resource.id",
      "Bundle.entry[1].resource.managingOrganization.reference",
      "Bundle.entry[2].fullUrl",
      "Bundle.entry[2].resource.id",
      "Bundle.entry[2].resource.subject.reference",
      "Bundle.entry[2].resource.code.coding[0].id",
    ]);
    expect(serializeResource(deidentifyFhir(resource, options()).document)).not.toContain(
      "coding-sodium",
    );
  });

  it("and its digest is the one the pass produced before the sweep widened", () => {
    // Captured by running this exact graph through the pass at the pin, with the datatype sweep
    // stashed out of `src/fhir/`. It is here as a HISTORICAL pin rather than as a restatement of the
    // assertion above: byte identity says the pass did nothing today, this says it also did nothing
    // yesterday, so a future change that starts acting here has to move a written-down number.
    // Re-captured once, when the Location gained its hospital `type`: a position is now kept only for
    // a facility type, so the input itself changed. The output is still the input, byte for byte.
    // Re-captured a second time when resource ids began to be replaced: the digest is now taken over
    // the document with the logical-id positions taken out (`withoutLinks`), the part the sweep owns.
    // Re-captured a third time when that skip was narrowed to resource ids and the Observation's coding
    // gained an element id, so an element id is in the bytes compared.
    // Re-captured a fourth time when element ids began to be replaced: like a resource id, an element
    // id is now taken out of the bytes compared (`withoutLinks`), the rest is still the input.
    expect(digest(run.after)).toMatchInlineSnapshot(`"efae78d4cf32743213420bdfaaa0f26e"`);
  });

  it("nothing is recorded as acted on but the logical ids", () => {
    expect(run.manifest).toEqual([]);
  });

  it("every named value survives, spelled out so a reader can see which ones were checked", () => {
    for (const survivor of [
      "ZZORGOWNNAME", // an organisation's own name: a string, never a HumanName
      "ZZORGALIAS",
      "ZZORGTYPEDISPLAY", // a Coding.display: a coded term, positively typed as one
      "Sodium [Moles/volume] in Serum or Plasma",
      "2951-2", // the Observation code
      "140", // its value
      "mmol/L", // its unit
      "final", // its status
    ]) {
      expect(run.after).toContain(survivor);
    }
  });

  it("and the residual inventory still measures every one of those positions", () => {
    for (const locus of [
      "Bundle.entry[0].resource.name",
      "Bundle.entry[0].resource.alias[0]",
      "Bundle.entry[2].resource.code.coding[0].code",
      "Bundle.entry[2].resource.valueQuantity.unit",
      "Bundle.entry[2].resource.status",
    ]) {
      expect(run.residuals).toContain(locus);
    }
    // A `Coding.display` is the one exception and it is not a gap: the pass decided it as display text
    // (kept here on the option, removed by default), so it is examined and stays out of this inventory.
    for (const locus of run.residuals) expect(locus.endsWith("coding[0].display")).toBe(false);
  });
});

describe("NON-VACUITY: the same graph with one name added does change, and only there", () => {
  const withName = pass({
    ...OVER_SCRUB_GRAPH,
    entry: [
      {
        ...OVER_SCRUB_GRAPH.entry[0],
        resource: {
          ...OVER_SCRUB_GRAPH.entry[0]?.resource,
          contact: [{ name: { family: "ZZORGCONTACTFAM" } }],
        },
      },
      ...OVER_SCRUB_GRAPH.entry.slice(1),
    ],
  });

  it("the added HumanName is removed and recorded", () => {
    expect(withName.after).not.toBe(withName.before);
    expect(withName.after).not.toContain("ZZORGCONTACTFAM");
    expect(withName.manifest.map((m) => m.locus)).toEqual([
      "Bundle.entry[0].resource.contact[0].name",
    ]);
  });

  it("and taking it back out reproduces the untouched document exactly", () => {
    const run = pass(OVER_SCRUB_GRAPH);
    expect(withName.after.replace(',"contact":[{}]', "").replace('"contact":[{}],', "")).toBe(
      run.after,
    );
  });
});

describe("a conformant R4 element that merely shares a property NAME with an Address", () => {
  // R4 gives several resources an element called `country`, and every one of them is a
  // `CodeableConcept` while `Address.country` is a `string`. The backbones carrying them make every
  // child optional, so a conformant instance can arrive with `country` and nothing else: closed for
  // `Address`, marked for `Address`, and not remotely an address. The classifier reads the marker's
  // VALUE SHAPE, which is what tells the two apart at the position instead of by luck.
  it("leaves MedicinalProductAuthorization.jurisdictionalAuthorization exactly as it arrived", () => {
    const run = pass({
      resourceType: "MedicinalProductAuthorization",
      jurisdictionalAuthorization: [{ country: { text: "US" } }],
    });
    expect(run.after).toBe(run.before);
    expect(run.manifest).toEqual([]);
  });

  it("leaves the same element alone when its other optional children are present", () => {
    const run = pass({
      resourceType: "MedicinalProductAuthorization",
      jurisdictionalAuthorization: [
        { country: { text: "US" }, legalStatusOfSupply: { text: "Rx" } },
      ],
    });
    expect(run.after).toBe(run.before);
    expect(run.manifest).toEqual([]);
  });

  it("leaves a Questionnaire.item alone: `prefix` is a HumanName marker and this is not a name", () => {
    // The mirror of the case above on the name side, and the reason the fail-closed block on a
    // marker-bearing complex is scoped to a position R4 TYPES as one of the two datatypes: at an
    // arbitrary element name the same evidence is a conformant structural backbone.
    const run = pass({
      resourceType: "Questionnaire",
      status: "active",
      item: [{ linkId: "q1", prefix: "A.", text: "ZZORGOWNNAME", type: "string" }],
    });
    expect(run.after).toBe(run.before);
    expect(run.manifest).toEqual([]);
  });

  it("leaves a MedicinalProduct.name backbone alone, at the typed element name `name` itself", () => {
    const run = pass({
      resourceType: "MedicinalProduct",
      name: [
        {
          productName: "ZZORGOWNNAME",
          namePart: [{ part: "ZZORGALIAS", type: { code: "invented" } }],
        },
      ],
    });
    expect(run.after).toBe(run.before);
    expect(run.manifest).toEqual([]);
  });

  it("leaves a SubstanceSpecification.name backbone alone, at that same element name", () => {
    // The other of exactly two conformant R4 backbones that sit at `name`. At a typed element name
    // the fail-closed rule blocks whatever the classifier cannot pin down, so these two are excluded
    // POSITIVELY, by the property R4 makes 1..1 on each plus the backbone's own closed property set.
    const run = pass({
      resourceType: "SubstanceSpecification",
      name: [
        {
          name: "ZZORGOWNNAME",
          type: { text: "Systematic" },
          preferred: true,
          official: [{ authority: { text: "USP" }, status: { text: "current" } }],
        },
      ],
    });
    expect(run.after).toBe(run.before);
    expect(run.manifest).toEqual([]);
  });

  it("blocks a product name carrying a property R4 does not define on that backbone", () => {
    // The exclusion is closed for the same reason the classification is: an unrecognized sibling
    // means the pass is not looking at the backbone it thinks it is. Fail closed there, and pay the
    // cost on NON-conformant input rather than on a released person name.
    const run = pass({
      resourceType: "MedicinalProduct",
      name: [{ productName: "ZZORGOWNNAME", vendorLabel: "ZZORGALIAS" }],
    });
    expect(run.after).not.toBe(run.before);
    expect(run.after).not.toContain("ZZORGOWNNAME");
    expect(run.manifest.map((m) => m.locus)).toEqual(["MedicinalProduct.name"]);
  });

  it("blocks a person's name hidden behind a product name's required property", () => {
    // The mirror half: carrying `productName` is not on its own a licence to descend, or a producer
    // could park a HumanName beside it and walk the family name out one primitive at a time.
    const run = pass({
      resourceType: "MedicinalProduct",
      name: [
        { productName: "ZZORGOWNNAME", family: "ZZORGCONTACTFAM", given: ["ZZORGCONTACTGIV"] },
      ],
    });
    expect(run.after).not.toContain("ZZORGCONTACTFAM");
    expect(run.after).not.toContain("ZZORGCONTACTGIV");
    expect(run.manifest.map((m) => m.locus)).toEqual(["MedicinalProduct.name"]);
  });

  it("does not extend the product-name exclusion to an element name R4 types as an Address", () => {
    // Both backbones sit at `name` and the exclusion is read at the position: the same bytes at
    // `address` are a shape the pass cannot read where R4 promised an Address, and are blocked.
    const run = pass({
      resourceType: "Location",
      address: { productName: "ZZORGOWNNAME" },
    });
    expect(run.after).not.toContain("ZZORGOWNNAME");
    expect(run.manifest.map((m) => m.locus)).toEqual(["Location.address"]);
  });
});

/**
 * Every marker property of both datatypes, with the value shape R4 gives it on that datatype and one
 * instance of the other shape. This is the whole discriminating rule in a table: `family`, `city`,
 * `district`, `state`, `postalCode` and `country` are `0..1` in R4 and so arrive as a bare value;
 * `given`, `prefix`, `suffix` and `line` are `0..*` and so arrive as an array, even for one item.
 */
const MARKER_SHAPES: readonly {
  readonly marker: string;
  readonly r4Shape: unknown;
  readonly otherShape: unknown;
}[] = [
  { marker: "family", r4Shape: "ZZORGCONTACTFAM", otherShape: ["ZZORGCONTACTFAM"] },
  { marker: "given", r4Shape: ["ZZORGCONTACTGIV"], otherShape: "ZZORGCONTACTGIV" },
  { marker: "prefix", r4Shape: ["ZZORGCONTACTPRE"], otherShape: "ZZORGCONTACTPRE" },
  { marker: "suffix", r4Shape: ["ZZORGCONTACTSUF"], otherShape: "ZZORGCONTACTSUF" },
  { marker: "line", r4Shape: ["ZZLOCSTREET"], otherShape: "ZZLOCSTREET" },
  { marker: "city", r4Shape: "ZZLOCCITY", otherShape: ["ZZLOCCITY"] },
  { marker: "district", r4Shape: "ZZLOCCOUNTY", otherShape: ["ZZLOCCOUNTY"] },
  { marker: "state", r4Shape: "MA", otherShape: ["MA"] },
  { marker: "postalCode", r4Shape: "01103", otherShape: ["01103"] },
  { marker: "country", r4Shape: "US", otherShape: ["US"] },
];

/**
 * One marker at one shape, at an element name R4 types as NEITHER datatype: the classifier alone.
 * `Encounter.location` is a backbone R4 defines, and the marker is a key it does not define there, so
 * what the classifier does not claim as a datatype is blocked as an unknown key at the marker's own
 * locus, and what it claims is acted on whole at the element: the two rows tell the two apart.
 */
function atUntypedName(marker: string, value: unknown): ReturnType<typeof pass> {
  return pass({ resourceType: "Encounter", status: "finished", location: [{ [marker]: value }] });
}

describe("a marker property is evidence only at the value shape R4 gives that marker", () => {
  // The class this holds, and it is a class rather than a case. A marker name is not the datatype's
  // private property: R4 hands the same name to elements elsewhere, and the backbones carrying them
  // make every child optional, so a conformant instance can arrive carrying the marker and nothing
  // else. It is then closed for the datatype and marked for it. Nothing about the instance separates
  // the two - which is why the separation is read off the marker's own value SHAPE at the position,
  // and never off a sibling the other element's definition happens to require. A required sibling is
  // an assumption about a document; this pass validates no conformance, so it is not one to make.

  it("leaves RequestGroup.action alone: a single-string `prefix` is a numbered step, not a name", () => {
    // R4 types `RequestGroup.action.prefix` as `0..1 string` and gives the backbone NO required
    // child, so `{ prefix }` alone is conformant. `HumanName.prefix` is `0..*`, so a name's prefix
    // arrives as an array and this one does not.
    const run = pass({
      resourceType: "RequestGroup",
      status: "active",
      intent: "proposal",
      action: [{ prefix: "1." }],
    });
    expect(run.after).toBe(run.before);
    expect(run.manifest).toEqual([]);
  });

  it("leaves PlanDefinition.action alone, the definitional twin of that same backbone", () => {
    const run = pass({
      resourceType: "PlanDefinition",
      status: "active",
      action: [{ prefix: "A." }],
    });
    expect(run.after).toBe(run.before);
    expect(run.manifest).toEqual([]);
  });

  it("leaves a nested action alone, and one inside a Bundle entry", () => {
    const nested = pass({
      resourceType: "RequestGroup",
      status: "active",
      intent: "proposal",
      action: [{ prefix: "1.", title: "Step one", action: [{ prefix: "1.1." }] }],
    });
    expect(nested.after).toBe(nested.before);
    expect(nested.manifest).toEqual([]);

    const bundled = pass({
      resourceType: "Bundle",
      type: "collection",
      entry: [
        {
          resource: {
            resourceType: "PlanDefinition",
            status: "active",
            action: [{ prefix: "A." }],
          },
        },
      ],
    });
    expect(bundled.after).toBe(bundled.before);
    expect(bundled.manifest).toEqual([]);
  });

  it("does not lean on a required sibling: a Questionnaire.item with no linkId survives too", () => {
    // `Questionnaire.item.linkId` is `1..1`, so an earlier form of this rule survived that backbone
    // by accident: the required child opened the closed half. That is an assumption about the
    // document, and this pass does no conformance validation, so a producer that omits `linkId` gets
    // its structural backbone destroyed. The shape test does not care either way.
    const run = pass({
      resourceType: "Questionnaire",
      status: "active",
      item: [{ prefix: "A." }],
    });
    expect(run.after).toBe(run.before);
    expect(run.manifest).toEqual([]);
  });

  it.each(MARKER_SHAPES)(
    "`$marker` at the other shape is not evidence, at a name R4 types as neither datatype",
    ({ marker, otherShape }) => {
      // Not claimed as a datatype: only the unknown key goes, with a row of its own that names its
      // position, not the key.
      const run = atUntypedName(marker, otherShape);
      expect(run.manifest.map((m) => `${m.locus} ${m.category}`)).toEqual([
        `Encounter.location[0].<withheld>[0] ${SAFE_HARBOR_CATEGORIES.OTHER_UNIQUE_ID}`,
      ]);
    },
  );

  it.each(MARKER_SHAPES)(
    "NON-VACUITY: `$marker` at the shape R4 gives it IS acted on at that same position",
    ({ marker, r4Shape }) => {
      // The other half of every row above. Without this the table would pass on a classifier that
      // stopped classifying anything, which is the mirror defect and the one that leaks.
      const run = atUntypedName(marker, r4Shape);
      expect(run.manifest.map((m) => m.locus)).toEqual(["Encounter.location"]);
    },
  );

  it("STATED COST: the same workflow backbone with a repeating `prefix` IS destroyed", () => {
    // The direction this rule fails in, asserted rather than left to be discovered. A `RequestGroup`
    // that emits its step prefix as an array is not conformant R4, and at that point the pass cannot
    // tell it from a person's name carrying only a prefix. It fails closed, which is the survivable
    // direction, and the cost lands on non-conformant input rather than on a released name.
    const run = pass({
      resourceType: "RequestGroup",
      status: "active",
      intent: "proposal",
      action: [{ prefix: ["ZZORGCONTACTPRE"] }],
    });
    expect(run.after).not.toContain("ZZORGCONTACTPRE");
    expect(run.manifest.map((m) => m.locus)).toEqual(["RequestGroup.action"]);
  });
});

describe("the sweep is keyed on the datatype, never on the category name", () => {
  it("a GEOGRAPHIC category still reaches only elements the classifier typed as an Address", () => {
    const run = pass({
      resourceType: "Endpoint",
      id: "ep9",
      // `Endpoint.address` is a url string in R4: a plain string at a name the sweep watches, and
      // the one place R4 puts a string there. It is not an Address, so it is not swept.
      address: "https://example.com/endpoint",
      status: "active",
    });
    expect(run.after).toBe(run.before);
    expect(run.manifest).toEqual([]);
    expect(SAFE_HARBOR_CATEGORIES.GEOGRAPHIC).toBe("GEOGRAPHIC");
  });
});
