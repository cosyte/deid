/**
 * **FHIR: the name and the address that are not on a person resource.**
 *
 * Which resource carries a person's name is a choice the producing system made, not a fact about the
 * document: the same home address arrives at `Patient.address` from one sender and at
 * `Location.address` from a home-health sender. A pass that decides by enclosing resource type
 * therefore hands a consumer coverage that depends on that choice. This suite pins the other rule: the
 * **element's own R4 datatype** decides, so a `HumanName` is removed and an `Address` is reduced
 * wherever the graph put them, with the same treatment and the same manifest shape a person resource
 * gets.
 *
 * Three halves, because the safe answer is not "act on more":
 *
 * - **Reach.** The name at `Organization.contact.name` and the address at `Location.address` are acted
 *   on, in a flat resource, in a `Bundle` entry and in a `contained` resource, and one manifest entry
 *   carrying the structural locus and no value is recorded for each.
 * - **Fail closed.** A swept `Address` the pass cannot read faithfully is removed **whole**: a
 *   four-digit `postalCode` yields no three-digit fragment, and an unexpected JSON shape at a part
 *   Safe Harbor would let it keep takes the element with it. At an element name R4 **types** as one of
 *   the two datatypes, so does a complex the classifier cannot pin down at all: a text-only
 *   representation, and equally a name or an address carrying a property R4 does not define, which the
 *   closed classification declines and which would otherwise ride out one primitive at a time. The
 *   residual that scoping leaves is asserted here too, so the limitation the package states is pinned
 *   by a test and not only by prose.
 * - **Measurement.** A position the widened sweep now examines leaves `unexaminedResiduals`, every
 *   position it still does not examine stays there, and the per-document totals still add up.
 *
 * Every value is a synthetic, ZZ-tagged sentinel declared in `scripts/phi-allow-list.txt`.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";
import { parseResource } from "@cosyte/fhir";

import {
  createDeidContext,
  DEID_DISPOSITION_CODES,
  profileOptions,
  SAFE_HARBOR_CATEGORIES,
  SAFE_HARBOR_PROFILE,
  type DeidManifestEntry,
} from "../../src/index.js";
import { deidentifyFhir, deidentifyFhirJson } from "../../src/fhir/index.js";

const C = SAFE_HARBOR_CATEGORIES;
const CODES = DEID_DISPOSITION_CODES;

const ctx = createDeidContext({
  key: "non-person-key-synthetic-hmac-key",
  patientId: "p-non-person",
});
const options = (): ReturnType<typeof profileOptions> => profileOptions(SAFE_HARBOR_PROFILE, ctx);

const FIXTURE = readFileSync(
  join(import.meta.dirname, "..", "fixtures", "fhir", "non-person-loci.json"),
  "utf8",
);

function run(resource: unknown): ReturnType<typeof deidentifyFhirJson> {
  return deidentifyFhirJson(JSON.stringify(resource), options());
}

/** The manifest entries whose locus ends with the given suffix. */
function at(manifest: readonly DeidManifestEntry[], suffix: string): DeidManifestEntry[] {
  return manifest.filter((m) => m.locus.endsWith(suffix));
}

/** Every unexamined-residual locus, and the sum of their counts. */
function residuals(result: ReturnType<typeof deidentifyFhirJson>): {
  loci: string[];
  total: number;
} {
  return {
    loci: result.unexaminedResiduals.map((r) => r.locus),
    total: result.unexaminedResiduals.reduce((sum, r) => sum + r.count, 0),
  };
}

const LOCATION_ADDRESS = {
  line: ["ZZLOCSTREET"],
  city: "ZZLOCCITY",
  district: "ZZLOCCOUNTY",
  state: "MA",
  postalCode: "01103",
};

describe("a person name on a resource whose type is not a person type", () => {
  it("removes the HumanName at Organization.contact.name and records ONE named locus, value-free", () => {
    const { json, manifest } = run({
      resourceType: "Organization",
      id: "org1",
      name: "ZZORGOWNNAME",
      contact: [{ name: { family: "ZZORGCONTACTFAM", given: ["ZZORGCONTACTGIV"] } }],
    });

    expect(json).not.toContain("ZZORGCONTACTFAM");
    expect(json).not.toContain("ZZORGCONTACTGIV");

    const entries = at(manifest, "contact[0].name");
    expect(entries).toHaveLength(1);
    expect(entries[0]?.locus).toBe("Organization.contact[0].name");
    expect(entries[0]?.category).toBe(C.NAMES);
    expect(entries[0]?.disposition).toBe("removed");
    expect(entries[0]?.code).toBe(CODES.DEID_CATEGORY_REMOVED);
    // Value-free: the manifest names the position and never the name that sat there.
    expect(JSON.stringify(manifest)).not.toContain("ZZORGCONTACTFAM");
  });

  it("removes a name whose ONLY marker is a `prefix`, at the shape R4 gives that marker", () => {
    // `HumanName.prefix` is `0..*`, so a conformant name's prefix arrives as an array. A name that
    // carries nothing else is still a name, and the marker is enough on its own.
    const { json, manifest } = run({
      resourceType: "Organization",
      contact: [{ name: { prefix: ["ZZORGCONTACTPRE"] } }],
    });
    expect(json).not.toContain("ZZORGCONTACTPRE");
    expect(manifest.map((m) => `${m.locus} ${m.category}`)).toEqual([
      "Organization.contact[0].name NAMES",
    ]);
  });

  it("reaches the same name inside a Bundle entry and inside a contained resource", () => {
    const contact = [{ name: { family: "ZZORGCONTACTFAM" } }];
    const bundle = run({
      resourceType: "Bundle",
      type: "collection",
      entry: [{ resource: { resourceType: "Organization", name: "ZZORGOWNNAME", contact } }],
    });
    expect(bundle.json).not.toContain("ZZORGCONTACTFAM");
    expect(at(bundle.manifest, "contact[0].name")[0]?.locus).toBe(
      "Bundle.entry[0].resource.contact[0].name",
    );

    const contained = run({
      resourceType: "Encounter",
      status: "finished",
      contained: [{ resourceType: "Organization", name: "ZZORGOWNNAME", contact }],
    });
    expect(contained.json).not.toContain("ZZORGCONTACTFAM");
    expect(at(contained.manifest, "contact[0].name")[0]?.locus).toBe(
      "Encounter.contained[0].contact[0].name",
    );
  });

  it("removes a name element per contact, a list where R4 puts one name whole", () => {
    const { json, manifest } = run({
      resourceType: "Organization",
      contact: [
        { name: { family: "ZZORGCONTACTFAM" } },
        { name: [{ family: "ZZORGCONTACTGIV" }, { family: "ZZLOCNAME" }] },
      ],
    });
    expect(json).not.toContain("ZZORGCONTACTFAM");
    expect(json).not.toContain("ZZORGCONTACTGIV");
    expect(json).not.toContain("ZZLOCNAME");
    expect(manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Organization.contact[0].name removed",
      "Organization.contact[1].name blocked",
    ]);
    expect(manifest[0]?.category).toBe(C.NAMES);
  });
});

describe("a postal address on a resource whose type is not a person type", () => {
  it("reduces Location.address to EXACTLY what the same address gets on a person resource", () => {
    const location = run({ resourceType: "Location", address: LOCATION_ADDRESS });
    const patient = run({ resourceType: "Patient", address: [LOCATION_ADDRESS] });

    const locAddress: unknown = (JSON.parse(location.json) as { address?: unknown }).address;
    const patAddresses = (JSON.parse(patient.json) as { address?: unknown[] }).address ?? [];

    // The worked case: no street, no city, no county, and the same ZIP treatment.
    expect(locAddress).toEqual({ state: "MA", postalCode: "011" });
    expect(locAddress).toEqual(patAddresses[0]);
    expect(location.json).not.toContain("ZZLOCSTREET");
    expect(location.json).not.toContain("ZZLOCCITY");
    expect(location.json).not.toContain("ZZLOCCOUNTY");

    // And the manifest row is the same row, at the position the address actually occupied.
    const locEntry = at(location.manifest, "address")[0];
    const patEntry = at(patient.manifest, "address")[0];
    expect(locEntry?.locus).toBe("Location.address");
    expect(locEntry?.category).toBe(C.GEOGRAPHIC);
    expect(locEntry?.disposition).toBe(patEntry?.disposition);
    expect(locEntry?.code).toBe(patEntry?.code);
    expect(JSON.stringify(location.manifest)).not.toContain("ZZLOCSTREET");
  });

  it("substitutes 000 for a restricted three-digit prefix, exactly as a person address does", () => {
    const address = { line: ["ZZORGCONTACTSTREET"], state: "NH", postalCode: "03601" };
    const org = run({ resourceType: "Organization", contact: [{ address }] });
    const patient = run({ resourceType: "Patient", address: [address] });

    expect(JSON.parse(org.json)).toEqual({
      resourceType: "Organization",
      contact: [{ address: { state: "NH", postalCode: "000" } }],
    });
    expect((JSON.parse(patient.json) as { address: unknown[] }).address[0]).toEqual({
      state: "NH",
      postalCode: "000",
    });
    expect(at(org.manifest, "contact[0].address")[0]?.code).toBe(CODES.DEID_CATEGORY_GENERALIZED);
  });

  it("reaches an Address element R4 does not name `address` (a choice-type locationAddress)", () => {
    const { json, manifest } = run({
      resourceType: "Claim",
      status: "active",
      accident: { locationAddress: { line: ["ZZLOCSTREET"], city: "ZZLOCCITY", state: "MA" } },
    });
    // The datatype decides, so an Address under a name no rule lists is still an Address.
    expect(json).not.toContain("ZZLOCSTREET");
    expect(json).not.toContain("ZZLOCCITY");
    expect(manifest.map((m) => m.locus)).toEqual(["Claim.accident.locationAddress"]);
    expect(manifest[0]?.category).toBe(C.GEOGRAPHIC);
  });

  it("keeps the state and the country of a swept address, the parts Safe Harbor permits", () => {
    const { json } = run({
      resourceType: "Location",
      address: { line: ["ZZLOCSTREET"], state: "MA", country: "US", postalCode: "02138" },
    });
    expect(JSON.parse(json)).toEqual({
      resourceType: "Location",
      address: { state: "MA", country: "US", postalCode: "021" },
    });
  });
});

describe("fail closed: a newly reached element the pass cannot handle faithfully", () => {
  it("retains NO ZIP fragment when the postalCode is not a whole zip code (0110, four digits)", () => {
    const { json, manifest } = run({
      resourceType: "Location",
      address: {
        line: ["ZZLOCSTREET"],
        city: "ZZLOCCITY",
        state: "MA",
        country: "US",
        postalCode: "0110",
      },
    });
    // The whole element goes: not the street, not the city, not the state, not a partial prefix.
    expect(JSON.parse(json)).toEqual({ resourceType: "Location" });
    expect(json).not.toContain("011");
    expect(json).not.toContain("postalCode");
    expect(json).not.toContain("ZZLOCSTREET");
    // And the disposition is recorded rather than silent.
    expect(manifest).toHaveLength(1);
    expect(manifest[0]?.locus).toBe("Location.address");
    expect(manifest[0]?.category).toBe(C.GEOGRAPHIC);
    expect(manifest[0]?.disposition).toBe("blocked");
    expect(manifest[0]?.code).toBe(CODES.DEID_LOCUS_BLOCKED);
  });

  it("CONTROL: the same address with a whole zip code is reduced, not blocked", () => {
    const { json, manifest } = run({
      resourceType: "Location",
      address: {
        line: ["ZZLOCSTREET"],
        city: "ZZLOCCITY",
        state: "MA",
        country: "US",
        postalCode: "01103",
      },
    });
    expect(JSON.parse(json)).toEqual({
      resourceType: "Location",
      address: { state: "MA", country: "US", postalCode: "011" },
    });
    expect(manifest[0]?.disposition).toBe("transformed");
  });

  it("blocks the whole element when a part it would keep verbatim is not a plain value", () => {
    const { json, manifest } = run({
      resourceType: "Location",
      address: {
        city: "ZZLOCCITY",
        // An unexpected JSON shape where R4 types a string: the applier re-emits a kept part
        // verbatim, so anything riding inside one would leave the pass unread.
        state: { coding: [{ code: "MA", display: "ZZLOCNAME" }] },
        postalCode: "01103",
      },
    });
    expect(JSON.parse(json)).toEqual({ resourceType: "Location" });
    expect(json).not.toContain("ZZLOCNAME");
    expect(json).not.toContain("ZZLOCCITY");
    expect(manifest[0]?.disposition).toBe("blocked");
  });

  it("blocks a HumanName carrying a property R4 does not define, at a typed position", () => {
    // The marker says a person's name is in here; the unrecognized sibling says the pass cannot read
    // the structure it was promised. Descending would hand `family` and `given` to the output one
    // primitive at a time, which is the shape of leak this rule exists to stop.
    const { json, manifest } = run({
      resourceType: "Organization",
      name: "ZZORGOWNNAME",
      contact: [
        { name: { family: "ZZORGCONTACTFAM", given: ["ZZORGCONTACTGIV"], nickname: "ZZLOCNAME" } },
      ],
    });
    expect(json).not.toContain("ZZORGCONTACTFAM");
    expect(json).not.toContain("ZZORGCONTACTGIV");
    expect(json).not.toContain("ZZLOCNAME"); // the unrecognized sibling goes with the element
    expect(json).toContain("ZZORGOWNNAME"); // the organisation's own name is a string, untouched
    expect(manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Organization.contact[0].name blocked",
    ]);
  });

  it("blocks an Address carrying a property R4 does not define, and keeps no ZIP fragment", () => {
    const { json, manifest } = run({
      resourceType: "Location",
      address: {
        line: ["ZZLOCSTREET"],
        city: "ZZLOCCITY",
        state: "MA",
        postalCode: "01103",
        county: "ZZLOCCOUNTY",
      },
    });
    expect(JSON.parse(json)).toEqual({ resourceType: "Location" });
    expect(json).not.toContain("011");
    expect(manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Location.address blocked",
    ]);
  });

  it("blocks a marker delivered at a shape R4 does not give it, at a typed position", () => {
    // The mirror of the classifier's shape test, and the reason tightening it costs no coverage
    // where R4 actually puts these datatypes. `Address.line` is `0..*` and `HumanName.given` is
    // `0..*`, so a bare string at either is not the marker R4 defines and the classifier declines.
    // At an element name the standard TYPED as one of the two, declining is not releasing: the pass
    // was promised an address and a name, could read neither, and blocks both whole.
    const address = run({
      resourceType: "Location",
      address: { line: "ZZLOCSTREET", city: "ZZLOCCITY" },
    });
    expect(JSON.parse(address.json)).toEqual({ resourceType: "Location" });
    expect(address.json).not.toContain("ZZLOCSTREET");
    expect(address.json).not.toContain("ZZLOCCITY");
    expect(address.manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Location.address blocked",
    ]);

    const name = run({
      resourceType: "Organization",
      contact: [{ name: { given: "ZZORGCONTACTGIV" } }],
    });
    expect(name.json).not.toContain("ZZORGCONTACTGIV");
    expect(name.manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Organization.contact[0].name blocked",
    ]);
  });

  it("reaches the same unreadable name inside a Bundle entry", () => {
    const { json, manifest } = run({
      resourceType: "Bundle",
      type: "collection",
      entry: [
        {
          resource: {
            resourceType: "Organization",
            contact: [{ name: { family: "ZZORGCONTACTFAM", nickname: "ZZLOCNAME" } }],
          },
        },
      ],
    });
    expect(json).not.toContain("ZZORGCONTACTFAM");
    expect(manifest.map((m) => m.locus)).toEqual(["Bundle.entry[0].resource.contact[0].name"]);
  });

  it("blocks a text-only Address at a choice-type locationAddress, the R4 name for that arm", () => {
    // F4's position: R4 types `Claim.accident.location[x]` as an Address, so a text-only form there is
    // an address the pass cannot key on, and the enumeration of typed element names carries the name.
    const { json, manifest } = run({
      resourceType: "Claim",
      status: "active",
      accident: { locationAddress: { text: "ZZLOCSTREET, ZZLOCCITY MA 01103" } },
    });
    expect(json).not.toContain("ZZLOCSTREET");
    expect(json).not.toContain("ZZLOCCITY");
    expect(manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Claim.accident.locationAddress blocked",
    ]);
  });

  it("blocks a HumanName at an open value[x] arm R4 types as one", () => {
    const { json, manifest } = run({
      resourceType: "Task",
      status: "requested",
      intent: "order",
      input: [
        { type: { coding: [{ code: "requester" }] }, valueHumanName: { text: "ZZORGCONTACTFAM" } },
      ],
    });
    expect(json).not.toContain("ZZORGCONTACTFAM");
    expect(manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Task.input[0].valueHumanName blocked",
    ]);
  });

  it("blocks a personal-datatype shape the classifier cannot pin down at a typed position", () => {
    const { json, manifest } = run({
      resourceType: "Organization",
      name: "ZZORGOWNNAME",
      contact: [{ name: { use: "official", text: "ZZORGCONTACTFAM ZZORGCONTACTGIV" } }],
      address: [{ text: "ZZORGSTREET, ZZORGCITY" }],
    });
    // A text-only name or address carries no marker the classifier can key on, and R4 types these two
    // positions as a HumanName and an Address, so the pass blocks rather than descends.
    expect(json).not.toContain("ZZORGCONTACTFAM");
    expect(json).not.toContain("ZZORGSTREET");
    expect(json).not.toContain("ZZORGCITY");
    // The organisation's OWN name is a plain string, not a HumanName, and is untouched.
    expect(json).toContain("ZZORGOWNNAME");
    expect(manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Organization.contact[0].name blocked",
      "Organization.address blocked",
    ]);
  });

  it("blocks a name whose every property is one R4 does not define, at a typed position", () => {
    // No `family`, no `given`, nothing the pass can key on and nothing that even resembles a name to
    // it - and R4 says a HumanName is what sits here. A rule that asked "does this look like a name?"
    // would descend and hand the value out; the rule asks "can the pass read the name it was
    // promised?", and the answer here is no.
    const { json, manifest } = run({
      resourceType: "Organization",
      contact: [{ name: { nickname: "ZZORGCONTACTFAM", salutation: "Dr" } }],
    });
    expect(json).not.toContain("ZZORGCONTACTFAM");
    expect(manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Organization.contact[0].name blocked",
    ]);
  });

  it("blocks a vendor-shaped address at a typed position, street, town and ZIP together", () => {
    const { json, manifest } = run({
      resourceType: "Location",
      address: { streetAddress: "ZZLOCSTREET", town: "ZZLOCCITY", zip: "01103" },
    });
    expect(JSON.parse(json)).toEqual({ resourceType: "Location" });
    expect(json).not.toContain("011");
    expect(manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Location.address blocked",
    ]);
  });

  it("an unrecognized sibling never UNBLOCKS an element the pass already could not read", () => {
    // The boundary is readability, not the presence of a foreign key. `{ text }` at this position is
    // blocked, so `{ text, streetAddress }` - strictly less readable - must be blocked too. A rule
    // keyed on the property set draws the line the other way round, which is a rule about the key.
    const alone = run({
      resourceType: "Location",
      address: { text: "ZZLOCSTREET, ZZLOCCITY MA 01103" },
    });
    const withSibling = run({
      resourceType: "Location",
      address: { text: "ZZLOCSTREET, ZZLOCCITY MA 01103", streetAddress: "ZZLOCSTREET" },
    });
    for (const result of [alone, withSibling]) {
      expect(JSON.parse(result.json)).toEqual({ resourceType: "Location" });
      expect(result.json).not.toContain("ZZLOCSTREET");
      expect(result.manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
        "Location.address blocked",
      ]);
    }
  });

  it("reaches that same shape inside a Bundle entry", () => {
    const { json, manifest } = run({
      resourceType: "Bundle",
      type: "collection",
      entry: [
        {
          resource: {
            resourceType: "Organization",
            contact: [{ name: { fullName: "ZZORGCONTACTFAM ZZORGCONTACTGIV", salutation: "Dr" } }],
          },
        },
      ],
    });
    expect(json).not.toContain("ZZORGCONTACTFAM");
    expect(json).not.toContain("ZZORGCONTACTGIV");
    expect(manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Bundle.entry[0].resource.contact[0].name blocked",
    ]);
  });

  it("adds no row for an EMPTY object at a typed position: there is nothing there to leak", () => {
    const { json, manifest } = run({ resourceType: "Location", id: "loc1", address: {} });
    // The logical id is replaced by its stand-in under its own rule (`resource-ids.test.ts`); the
    // empty address is not written (the output holds no empty element) and adds no row.
    expect(JSON.parse(json)).toEqual({ resourceType: "Location", id: "1" });
    expect(manifest.map((m) => `${m.locus} ${m.code}`)).toEqual([
      `Location.id ${DEID_DISPOSITION_CODES.DEID_IDENTIFIER_SUBSTITUTED}`,
    ]);
  });

  it("walks the unclaimed items of a list that mixes a swept element with something else", () => {
    // At an element name R4 does NOT type as one of the two datatypes only a positively classified
    // item is claimed, so the item beside it is walked exactly as it always was. The sweep must not
    // take a neighbour with it in either direction.
    const { json, manifest, unexaminedResiduals } = run({
      resourceType: "Encounter",
      location: [
        { line: ["ZZORGSTREET"], city: "ZZORGCITY", state: "MA", postalCode: "02138" },
        // Not a personal datatype: no marker, and `status` and `period` are on neither property set.
        { status: "active", period: { start: "2019-03-14" } },
      ],
    });
    expect(json).not.toContain("ZZORGSTREET");
    expect(json).not.toContain("ZZORGCITY");
    expect(json).toContain('"status":"active"'); // walked, not swept
    expect(json).toContain('"start":"2019"'); // and its universal date rule still ran
    expect(manifest.map((m) => `${m.locus} ${m.category}`)).toEqual([
      "Encounter.location[0] GEOGRAPHIC",
      "Encounter.location[1].period.start DATES",
    ]);
    expect(unexaminedResiduals.map((r) => r.locus)).toEqual(["Encounter.location[1].status"]);
  });

  it("claims EVERY item of a list at a TYPED element name, the unreadable ones included", () => {
    // The same two items at `address`, where R4 has said an Address belongs. The second is not a
    // neighbour the pass may leave alone there: the standard promised an address and handed the pass
    // a shape it cannot read, so the whole item goes, the sibling that made it unreadable with it.
    const { json, manifest } = run({
      resourceType: "Organization",
      address: [
        { line: ["ZZORGSTREET"], city: "ZZORGCITY", state: "MA", postalCode: "02138" },
        { description: "ZZLOCNAME", effectiveDateTime: "2019-03-14" },
      ],
    });
    expect(json).not.toContain("ZZORGSTREET");
    expect(json).not.toContain("ZZORGCITY");
    expect(json).not.toContain("ZZLOCNAME");
    expect(json).not.toContain("2019");
    expect(manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Organization.address[0] transformed",
      "Organization.address[1] blocked",
    ]);
  });

  it("STATED RESIDUAL: an unreadable name shape at a position R4 does NOT type is left alone", () => {
    // The limit the package states rather than hides. `Questionnaire.item` carries `prefix` (a
    // HumanName marker) beside `linkId` (a property no personal datatype defines), and blocking that
    // shape wherever it appears would destroy conformant structural and clinical content. So outside
    // the enumerated typed element names the pass declines, counts the positions as unexamined, and
    // says so in `docs-content/limitations.md`.
    const { json, manifest, unexaminedResiduals } = run({
      resourceType: "Questionnaire",
      status: "active",
      item: [{ linkId: "1", prefix: "ZZITEMPREFIX", text: "ZZITEMTEXT", type: "string" }],
    });
    expect(json).toContain("ZZITEMPREFIX");
    expect(manifest).toEqual([]);
    // Honest about it: every position it declined is on the unexamined inventory.
    expect(unexaminedResiduals.map((r) => r.locus)).toEqual([
      "Questionnaire.status",
      "Questionnaire.item[0].linkId",
      "Questionnaire.item[0].prefix",
      "Questionnaire.item[0].text",
      "Questionnaire.item[0].type",
    ]);
    // The same shape under a key R4 does not define is not left alone: the key is blocked whole.
    const vendor = run({
      resourceType: "Claim",
      status: "active",
      accident: {
        vendorLocation: { line: ["ZZLOCSTREET"], city: "ZZLOCCITY", county: "ZZLOCCOUNTY" },
      },
    });
    expect(vendor.json).not.toContain("ZZLOC");
    expect(vendor.manifest.map((m) => `${m.locus} ${m.disposition}`)).toEqual([
      "Claim.accident.<withheld>[0] blocked",
    ]);
  });

  it("leaves the same ambiguous shape alone at a position R4 does not type as one of these", () => {
    // `{ text }` at a coded element is a CodeableConcept carrying only its text: an Observation code,
    // a dose unit and an order status all take that shape. The sweep does not read it as a name; the
    // text itself is display text beside a code, which its own rule removes (`./display-text.test.ts`).
    const { json, manifest } = run({
      resourceType: "Observation",
      status: "final",
      code: { text: "Sodium" },
      valueCodeableConcept: { text: "Normal" },
    });
    expect(json).not.toContain("Sodium");
    expect(json).not.toContain("Normal");
    expect(json).toContain('"status":"final"');
    expect(manifest.map((m) => `${m.locus} ${m.code}`)).toEqual([
      "Observation.code.text DEID_DISPLAY_TEXT_REMOVED",
      "Observation.valueCodeableConcept.text DEID_DISPLAY_TEXT_REMOVED",
    ]);
  });
});

describe("the residual inventory after the sweep widened", () => {
  const withSwept = run({
    resourceType: "Location",
    id: "loc1",
    status: "active",
    name: "ZZLOCNAME",
    address: LOCATION_ADDRESS,
  });
  const withoutAddress = run({
    resourceType: "Location",
    id: "loc1",
    status: "active",
    name: "ZZLOCNAME",
  });
  const withUnsweptShape = run({
    resourceType: "Location",
    id: "loc1",
    status: "active",
    name: "ZZLOCNAME",
    // Not a personal datatype at all: a string R4 defines on a Location, at an element name R4
    // types as neither datatype, so the sweep declines it and the walk passes it as it always did.
    description: "ZZLOCSTREET",
  });

  it("a position the sweep now examines is no longer reported as unexamined", () => {
    for (const locus of residuals(withSwept).loci) {
      expect(locus.startsWith("Location.address")).toBe(false);
    }
    expect(at(withSwept.manifest, "address")).toHaveLength(1);
  });

  it("and every position it still does not examine is still reported", () => {
    // The logical id is examined too: it is replaced by a stand-in and recorded in the manifest.
    expect(residuals(withSwept).loci).toEqual(["Location.status", "Location.name"]);
  });

  it("so the two counts for one document sum to the same total as before", () => {
    // The swept address contributes NO unexamined position (the pass examined it and says so in the
    // manifest), which is exactly the total the same document without that element measures.
    expect(residuals(withSwept).total).toBe(residuals(withoutAddress).total);
    // NON-VACUITY: an element at the same position that the sweep does NOT reach still contributes
    // its positions, so the equality above is a measurement rather than an enumeration that stopped.
    expect(residuals(withUnsweptShape).total).toBe(residuals(withoutAddress).total + 1);
    expect(residuals(withUnsweptShape).loci).toContain("Location.description");
    // The one row is the logical id's stand-in, a rule of its own; the sweep recorded nothing.
    expect(withUnsweptShape.manifest.map((m) => `${m.locus} ${m.code}`)).toEqual([
      `Location.id ${DEID_DISPOSITION_CODES.DEID_IDENTIFIER_SUBSTITUTED}`,
    ]);
  });

  it("nothing beneath a swept element is enumerated, and no record carries a value", () => {
    const org = run({
      resourceType: "Organization",
      contact: [{ name: { family: "ZZORGCONTACTFAM", given: ["ZZORGCONTACTGIV"] } }],
    });
    for (const locus of residuals(org).loci) {
      expect(locus.startsWith("Organization.contact[0].name")).toBe(false);
    }
    const serialized = JSON.stringify(org.unexaminedResiduals);
    for (const sentinel of ["ZZORGCONTACTFAM", "ZZORGCONTACTGIV"]) {
      expect(serialized).not.toContain(sentinel);
    }
  });
});

describe("the committed non-person fixture, end to end", () => {
  const { resource } = parseResource(FIXTURE);
  const { document, manifest, unexaminedResiduals } = deidentifyFhir(resource, options());

  it("acts on every name- and address-typed element it carries, and nothing else", () => {
    // The logical ids, their fullUrls and the references to them are replaced by their own rule
    // (`resource-ids.test.ts`); every other row is the sweep's.
    // The display text beside each code is removed by its own rule (`display-text.test.ts`) too.
    const swept = manifest.filter(
      (m) =>
        m.code !== DEID_DISPOSITION_CODES.DEID_IDENTIFIER_SUBSTITUTED &&
        m.code !== DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_REMOVED,
    );
    for (const m of manifest) {
      if (m.code === DEID_DISPOSITION_CODES.DEID_IDENTIFIER_SUBSTITUTED) {
        expect(m.locus).toMatch(/(\.id|\.fullUrl|\.reference)$/);
      }
    }
    expect(swept.map((m) => `${m.locus} ${m.category}`)).toEqual([
      "Bundle.entry[0].resource.address GEOGRAPHIC",
      "Bundle.entry[0].resource.contact[0].name NAMES",
      "Bundle.entry[0].resource.contact[0].address GEOGRAPHIC",
      "Bundle.entry[1].resource.address GEOGRAPHIC",
      // A plain string where Location.address belongs: blocked under the catch-all category.
      "Bundle.entry[2].resource.address OTHER_UNIQUE_ID",
      // AuditEvent.agent.network.address: a machine name, an IP address or a phone number.
      "Bundle.entry[5].resource.agent[0].network.address OTHER_UNIQUE_ID",
      // A plain string where InsurancePlan.contact.name, a HumanName, belongs: blocked as well.
      "Bundle.entry[7].resource.contact[0].name OTHER_UNIQUE_ID",
      // A ValueSet contact's name: a string in R4, and the name of the individual to contact.
      "Bundle.entry[8].resource.contact[0].name NAMES",
    ]);
  });

  it("leaves the organisation's own name, its telecom and the clinical values in place", () => {
    const json = JSON.stringify(document);
    // The display text beside a code is not one of them: it is removed and its code kept.
    expect(json).not.toContain("ZZORGTYPEDISPLAY");
    for (const survivor of [
      "ZZORGOWNNAME",
      "555-000-8881",
      "555-000-8882",
      "ZZLOCNAME",
      "2951-2",
      "mmol/L",
      "final",
      // The wiring survives with its ids replaced: the resource type stays in front of the stand-in.
      "Organization/",
      "Patient/",
      "https://example.org/fhir/endpoint",
      "mllp:interface.example.org:9234",
      "ZZPLANOWNNAME",
      "ZZVSOWNNAME",
    ]) {
      expect(json).toContain(survivor);
    }
  });

  it("keeps the audit trail value-free, in both lists", () => {
    const trail = JSON.stringify({ manifest, unexaminedResiduals });
    for (const sentinel of [
      "ZZORGCONTACTFAM",
      "ZZORGCONTACTGIV",
      "ZZORGCONTACTSTREET",
      "ZZORGCONTACTCITY",
      "ZZORGSTREET",
      "ZZORGCITY",
      "ZZLOCSTREET",
      "ZZLOCCITY",
      "ZZLOCCOUNTY",
      "ZZLOCADDRSTRING",
      "ZZAUDITHOST",
      "ZZPLANCONTACTNAME",
      "ZZVSCONTACTNAME",
    ]) {
      expect(trail).not.toContain(sentinel);
    }
  });
});
