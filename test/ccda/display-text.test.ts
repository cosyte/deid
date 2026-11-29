/**
 * **C-CDA: the display text beside a code is removed, and the code is kept.**
 *
 * A coded element's `@displayName` and the text of an `<originalText>` are typed by a person or copied
 * from a local code list, so either can carry a name, a date or a place. In the clinical body both
 * used to be handed through, and a header coded element kept its `@displayName`. Now every
 * `@displayName` (envelope, header and body) and the text of every body `<originalText>` (text nodes
 * and CDATA alike) is removed with a `DEID_DISPLAY_TEXT_REMOVED` row that carries no value, and the
 * `@code`, `@codeSystem` and the `<reference>` into the narrative stay. A header `<originalText>` was
 * already blocked by the person sweep and still is, whatever the options say. `keepDisplayText` keeps
 * the rest under a policy that does not claim the `safe-harbor` label, and the adapter checks its own
 * output.
 *
 * Every value is synthetic and built here.
 */

import { parseCcda, parseSecureXml, resolveLimits } from "@cosyte/ccda";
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
import { deidentifyCcda } from "../../src/ccda/index.js";
import { assertNoCcdaDisplayText } from "../../src/ccda/display-text.js";

const ctx = createDeidContext({ key: "ccda-display-text-synthetic-key", patientId: "p" });

/** Plainly fake text a person might type beside a code. */
const PLANTED = {
  docDisplay: "ZZDOCDISPLAY Zzccdaname",
  genderDisplay: "ZZGENDERDISPLAY Zzccdaplace",
  headerOriginal: "ZZHEADERORIG Zzccdaname",
  sectionDisplay: "ZZSECTIONDISPLAY 19000101",
  obsDisplay: "ZZOBSDISPLAY Zzccdadoc",
  obsOriginal: "ZZOBSORIG seen by Zzccdadoc",
  translationDisplay: "ZZTRANSDISPLAY Zzccdaplace",
  valueDisplay: "ZZVALDISPLAY Zzccdaname",
  valueOriginal: "ZZVALORIG 19000102",
  nestedDisplay: "ZZNESTEDDISPLAY Zzccdadoc",
} as const;

const LOINC = 'codeSystem="2.16.840.1.113883.6.1"';

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<ClinicalDocument xmlns="urn:hl7-org:v3" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <typeId root="2.16.840.1.113883.1.3" extension="POCD_HD000040"/>
  <id root="2.16.840.1.113883.19.5.99999.1" extension="ZZDOC-1"/>
  <code code="34133-9" ${LOINC} displayName="${PLANTED.docDisplay}"/>
  <effectiveTime value="20200102"/>
  <confidentialityCode code="N" codeSystem="2.16.840.1.113883.5.25"/>
  <recordTarget>
    <patientRole>
      <id root="2.16.840.1.113883.19.5" extension="ZZMRNDISPLAY1"/>
      <patient>
        <administrativeGenderCode code="F" codeSystem="2.16.840.1.113883.5.1" displayName="${PLANTED.genderDisplay}">
          <originalText>${PLANTED.headerOriginal}</originalText>
        </administrativeGenderCode>
      </patient>
    </patientRole>
  </recordTarget>
  <component>
    <structuredBody>
      <component>
        <section>
          <code code="30954-2" ${LOINC} displayName="${PLANTED.sectionDisplay}"/>
          <text><content ID="zz-1">ZZNARRATIVE</content></text>
          <entry>
            <observation classCode="OBS" moodCode="EVN">
              <code code="2951-2" ${LOINC} displayName="${PLANTED.obsDisplay}">
                <originalText>${PLANTED.obsOriginal}<reference value="#zz-1"/></originalText>
                <translation code="ZZ-T1" codeSystem="2.16.840.1.113883.19.99" displayName="${PLANTED.translationDisplay}"/>
              </code>
              <statusCode code="completed"/>
              <value xsi:type="CD" code="ZZ-V1" codeSystem="2.16.840.1.113883.19.99" displayName="${PLANTED.valueDisplay}">
                <originalText><![CDATA[${PLANTED.valueOriginal}]]></originalText>
              </value>
              <entryRelationship typeCode="SUBJ">
                <observation classCode="OBS" moodCode="EVN">
                  <code code="ZZ-N1" codeSystem="2.16.840.1.113883.19.99" displayName="${PLANTED.nestedDisplay}"/>
                </observation>
              </entryRelationship>
            </observation>
          </entry>
        </section>
      </component>
    </structuredBody>
  </component>
</ClinicalDocument>`;

/** Run the adapter on the document above. */
function run(options: Parameters<typeof deidentifyCcda>[1] = {}) {
  const { document, manifest, unexaminedResiduals } = deidentifyCcda(parseCcda(XML), {
    context: ctx,
    ...options,
  });
  return { wire: document.toString(), manifest, unexaminedResiduals };
}

const RESEARCH = defineDeidPolicy({ name: "synthetic-ccda-display-research" });

describe("every displayName and body originalText is removed, and every code kept", () => {
  it.each([
    ["the default", {}],
    ["Safe Harbor", profileOptions(SAFE_HARBOR_PROFILE, ctx)],
    ["the Limited Data Set", profileOptions(LIMITED_DATA_SET_PROFILE, ctx)],
  ])("under %s, no planted text reaches the output", (_name, options) => {
    const { wire, manifest, unexaminedResiduals } = run(options);
    for (const planted of Object.values(PLANTED)) expect(wire).not.toContain(planted);
    for (const code of ['code="34133-9"', 'code="F"', 'code="2951-2"', 'code="ZZ-T1"']) {
      expect(wire).toContain(code);
    }
    expect(wire).toContain('code="ZZ-V1"');
    expect(wire).toContain('code="ZZ-N1"');
    expect(wire).toContain('<reference value="#zz-1"/>');
    expect(wire).not.toContain("displayName");
    const audit = JSON.stringify({ manifest, unexaminedResiduals });
    for (const planted of Object.values(PLANTED)) expect(audit).not.toContain(planted);
  });

  it("records one removed row per position; the header originalText stays blocked", () => {
    const { manifest } = run();
    const rows = manifest.filter(
      (m) => m.code === DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_REMOVED,
    );
    expect(rows.map((m) => m.locus)).toEqual([
      "code@displayName",
      "recordTarget/patientRole/patient/administrativeGenderCode@displayName",
      "component/structuredBody/component/section/code@displayName",
      "component/structuredBody/component/section/entry/observation/code@displayName",
      "component/structuredBody/component/section/entry/observation/code/originalText",
      "component/structuredBody/component/section/entry/observation/code/translation@displayName",
      "component/structuredBody/component/section/entry/observation/value@displayName",
      "component/structuredBody/component/section/entry/observation/value/originalText",
      "component/structuredBody/component/section/entry/observation/entryRelationship/observation/code@displayName",
    ]);
    expect(
      manifest.find(
        (m) => m.locus === "recordTarget/patientRole/patient/administrativeGenderCode/originalText",
      )?.code,
    ).toBe(DEID_DISPOSITION_CODES.DEID_LOCUS_BLOCKED);
  });
});

describe("what the removal hands through, and what it refuses", () => {
  it("does not count a removed CDATA section as an unexamined position", () => {
    const loci = run().unexaminedResiduals.map((r) => r.locus);
    // The reference into the narrative is kept, and counted as every kept attribute is.
    expect(loci.filter((l) => l.includes("originalText"))).toEqual([
      "component/structuredBody/component/section/entry/observation/code/originalText/reference@value",
    ]);
  });

  it("refuses a header originalText holding CDATA, which the person sweep does not remove", () => {
    const xml = XML.replace(
      `<originalText>${PLANTED.headerOriginal}</originalText>`,
      `<originalText><![CDATA[${PLANTED.headerOriginal}]]></originalText>`,
    );
    let thrown: unknown;
    try {
      deidentifyCcda(parseCcda(xml), { context: ctx });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(DeidError);
    expect((thrown as DeidError).code).toBe(FATAL_CODES.DEID_OUTPUT_INVALID);
    expect((thrown as DeidError).message).not.toContain(PLANTED.headerOriginal);
  });
});

describe("the output check", () => {
  it("refuses a document that still holds a displayName or originalText text, and passes one without", () => {
    const root = (xml: string) =>
      parseSecureXml(xml, resolveLimits(undefined), () => {}).documentElement;
    const doc = (body: string): string =>
      `<ClinicalDocument xmlns="urn:hl7-org:v3">${body}</ClinicalDocument>`;
    for (const body of [
      `<code code="ZZ" displayName="${PLANTED.docDisplay}"/>`,
      `<code code="ZZ"><originalText>${PLANTED.obsOriginal}</originalText></code>`,
    ]) {
      const el = root(doc(body));
      expect(el).not.toBeNull();
      let thrown: unknown;
      try {
        if (el !== null) assertNoCcdaDisplayText(el);
      } catch (err) {
        thrown = err;
      }
      expect((thrown as DeidError).code).toBe(FATAL_CODES.DEID_OUTPUT_INVALID);
    }
    const clean = root(
      doc('<code code="ZZ"><originalText> <reference value="#a"/> </originalText></code>'),
    );
    expect(() => {
      if (clean !== null) assertNoCcdaDisplayText(clean);
    }).not.toThrow();
  });
});

describe("keepDisplayText keeps them, under a policy that does not claim the label", () => {
  it("keeps each one and records each keep; the header originalText stays blocked", () => {
    const { wire, manifest } = run({ policy: RESEARCH, keepDisplayText: true });
    for (const [key, planted] of Object.entries(PLANTED)) {
      if (key === "headerOriginal") expect(wire).not.toContain(planted);
      else expect(wire).toContain(planted);
    }
    expect(
      manifest.filter((m) => m.code === DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_RETAINED),
    ).toHaveLength(9);
  });

  it("is refused under a policy named safe-harbor", () => {
    let thrown: unknown;
    try {
      run({ keepDisplayText: true });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(DeidError);
    expect((thrown as DeidError).code).toBe(FATAL_CODES.DEID_POLICY_INVALID);
  });
});

describe("what the rule reads, and what it leaves", () => {
  const body = (entry: string): string =>
    XML.replace(
      "</structuredBody>",
      `<component><section><text><content displayName="ZZNARRDISPLAY">ZZNARR</content></text>${entry}</section></component></structuredBody>`,
    );

  it("removes an originalText under any namespace prefix, and what it holds but a reference", () => {
    const xml = body(
      `<entry><observation classCode="OBS" moodCode="EVN"><code code="ZZ-F1" codeSystem="2.16.840.1.113883.19.99">` +
        `<x:originalText xmlns:x="urn:example:zz">ZZFOREIGNORIG</x:originalText>` +
        `<originalText>ZZWITHCOMMENT<!-- ZZCOMMENTKEPT --></originalText>` +
        `<originalText><!-- ZZONLYCOMMENT --></originalText>` +
        `</code></observation></entry>`,
    );
    const { document, unexaminedResiduals, manifest } = deidentifyCcda(parseCcda(xml), {
      context: ctx,
    });
    const wire = document.toString();
    expect(wire).not.toContain("ZZFOREIGNORIG");
    expect(wire).not.toContain("ZZWITHCOMMENT");
    // An originalText that holds text loses every child but its reference, a comment included; one
    // that holds only a comment holds no text, keeps it, and it is counted.
    expect(wire).not.toContain("ZZCOMMENTKEPT");
    expect(wire).toContain("ZZONLYCOMMENT");
    const loci = unexaminedResiduals.map((r) => r.locus);
    expect(loci.filter((l) => l.endsWith("#comment"))).toHaveLength(1);
    // Nothing below the blocked narrative is read: its displayName goes with it, and gets no row.
    expect(wire).not.toContain("ZZNARRDISPLAY");
    expect(manifest.filter((m) => m.locus.includes("/text/"))).toEqual([]);
  });

  it("still counts a CDATA section an edit does not remove", () => {
    const xml = XML.replace("<patient>", "<patient><zzNote><![CDATA[ZZHEADERCDATA]]></zzNote>");
    const loci = deidentifyCcda(parseCcda(xml), { context: ctx }).unexaminedResiduals.map(
      (r) => r.locus,
    );
    expect(loci).toContain("recordTarget/patientRole/patient/zzNote/#cdata-section");
  });

  it("says what was found and that nothing is returned, naming no value", () => {
    let thrown: unknown;
    try {
      deidentifyCcda(
        parseCcda(
          XML.replace(
            `<originalText>${PLANTED.headerOriginal}</originalText>`,
            `<originalText><![CDATA[${PLANTED.headerOriginal}]]></originalText>`,
          ),
        ),
        { context: ctx },
      );
    } catch (err) {
      thrown = err;
    }
    expect((thrown as DeidError).message).toBe(
      "a displayName or originalText was found in this run's C-CDA output after the pass removed " +
        "every one it reached; no de-identified document is returned for output that still holds " +
        "that free text",
    );
  });
});

describe("text a child element of originalText holds, and a displayName in another namespace", () => {
  const SDTC = "urn:hl7-org:sdtc";
  const xml = XML.replace(
    '<ClinicalDocument xmlns="urn:hl7-org:v3"',
    `<ClinicalDocument xmlns="urn:hl7-org:v3" xmlns:sdtc="${SDTC}"`,
  ).replace(
    "</structuredBody>",
    `<component><section><code code="ZZ-S2" codeSystem="2.16.840.1.113883.19.99" sdtc:displayName="ZZSDTCDISPLAY"/>` +
      `<entry><observation classCode="OBS" moodCode="EVN"><code code="ZZ-C2" codeSystem="2.16.840.1.113883.19.99">` +
      `<originalText><content ID="zz-c">ZZCHILDTEXT<sub>ZZDEEPTEXT</sub></content><reference value="#zz-c"/></originalText>` +
      `</code></observation></entry></section></component></structuredBody>`,
  );

  it("removes both, keeps the code and the reference, and records each", () => {
    const { document, manifest, unexaminedResiduals } = deidentifyCcda(parseCcda(xml), {
      context: ctx,
    });
    const wire = document.toString();
    for (const text of ["ZZCHILDTEXT", "ZZDEEPTEXT", "ZZSDTCDISPLAY"]) {
      expect(wire).not.toContain(text);
    }
    expect(wire).toContain('code="ZZ-C2"');
    expect(wire).toContain('<reference value="#zz-c"/>');
    const loci = manifest
      .filter((m) => m.code === DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_REMOVED)
      .map((m) => m.locus);
    expect(loci).toContain("component/structuredBody/component[1]/section/code@sdtc:displayName");
    expect(loci).toContain(
      "component/structuredBody/component[1]/section/entry/observation/code/originalText",
    );
    const residuals = unexaminedResiduals.map((r) => r.locus);
    expect(residuals.filter((l) => l.includes("originalText/content"))).toEqual([]);
  });

  it("is refused by the output check when left behind", () => {
    const root = (body: string) =>
      parseSecureXml(
        `<ClinicalDocument xmlns="urn:hl7-org:v3" xmlns:sdtc="${SDTC}">${body}</ClinicalDocument>`,
        resolveLimits(undefined),
        () => {},
      ).documentElement;
    for (const body of [
      '<code code="ZZ" sdtc:displayName="ZZSDTCDISPLAY"/>',
      '<code code="ZZ"><originalText><content>ZZCHILDTEXT</content></originalText></code>',
    ]) {
      const el = root(body);
      expect(() => {
        if (el !== null) assertNoCcdaDisplayText(el);
      }).toThrow(DeidError);
    }
  });

  it("keeps both on the caller's opt-in", () => {
    const { document } = deidentifyCcda(parseCcda(xml), {
      context: ctx,
      policy: RESEARCH,
      keepDisplayText: true,
    });
    const wire = document.toString();
    for (const text of ["ZZCHILDTEXT", "ZZDEEPTEXT", "ZZSDTCDISPLAY"]) expect(wire).toContain(text);
  });
});

describe("the edges of what an originalText holds", () => {
  const entry = (originalText: string): string =>
    XML.replace(
      "</structuredBody>",
      `<component><section><entry><observation classCode="OBS" moodCode="EVN">` +
        `<code code="ZZ-E1" codeSystem="2.16.840.1.113883.19.99">${originalText}</code>` +
        `</observation></entry></section></component></structuredBody>`,
    );
  const run2 = (xml: string) => deidentifyCcda(parseCcda(xml), { context: ctx });
  const ORIG = "component/structuredBody/component[1]/section/entry/observation/code/originalText";

  it("leaves one whose only child is an empty element alone, and records nothing", () => {
    const { document, manifest } = run2(entry('<originalText><content ID="zz-e"/></originalText>'));
    expect(document.toString()).toContain('<content ID="zz-e"/>');
    expect(manifest.map((m) => m.locus)).not.toContain(ORIG);
  });

  it("removes text written inside the reference, and keeps the reference and its value", () => {
    const { document, manifest, unexaminedResiduals } = run2(
      entry(
        '<originalText><reference value="#zz-r">ZZREFTEXT<!-- ZZREFCOMMENT --></reference></originalText>',
      ),
    );
    const wire = document.toString();
    expect(wire).not.toContain("ZZREFTEXT");
    expect(wire).toContain('<reference value="#zz-r"/>');
    expect(manifest.map((m) => m.locus)).toContain(ORIG);
    expect(unexaminedResiduals.map((r) => r.locus)).toEqual(
      expect.arrayContaining([`${ORIG}/reference@value`]),
    );
    expect(unexaminedResiduals.map((r) => r.locus)).not.toContain(`${ORIG}/reference`);
    expect(wire).not.toContain("ZZREFCOMMENT");
    expect(unexaminedResiduals.map((r) => r.locus)).not.toContain(`${ORIG}/reference/#comment`);
  });

  it("counts an element's own text once, at the element, never as character data too", () => {
    const xml = XML.replace(
      "</structuredBody>",
      "<component><section><zzThing>ZZTHINGTEXT</zzThing></section></component></structuredBody>",
    );
    const loci = run2(xml).unexaminedResiduals.map((r) => r.locus);
    expect(loci.filter((l) => l.includes("zzThing"))).toEqual([
      "component/structuredBody/component[1]/section/zzThing",
    ]);
  });
});
