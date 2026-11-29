/**
 * **HL7 v2: the display text of every coded element the pass keeps is removed, and the code kept.**
 *
 * A `CE` carries text (`CE.2`) and alternate text (`CE.5`) beside its codes, and a `CWE` carries
 * original text (`CWE.9`) too. That text is typed by a person or copied from a local code list, so it
 * can carry a name, a date or a place, and the pass used to hand it through in every coded field of a
 * segment it keeps, `OBX-5` included when `OBX-2` types it `CE` or `CWE`. Now each non-empty text
 * component is removed with a `DEID_DISPLAY_TEXT_REMOVED` row that carries no value, at a field (`OBR-4`),
 * at a coded component of a composite field (`OBR-15.1`, a specimen source), and in a segment the
 * locus map handles field by field (`PID-10`). The codes and coding systems stay. `keepDisplayText`
 * keeps the text under a policy that does not claim the `safe-harbor` label, and the adapter checks
 * the wire it returns.
 *
 * Every value is synthetic and built here.
 */

import { parseHL7 } from "@cosyte/hl7";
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
import { applyHl7, deidentifyHl7String, extractHl7Loci } from "../../src/hl7/index.js";
import { assertNoCodedText, codedTextPositions } from "../../src/hl7/coded-text.js";
import { HL7_CODED_LOCI, HL7_CODED_LOCI_DOMAIN } from "../../src/hl7/coded-loci.js";

const ctx = createDeidContext({ key: "hl7-coded-text-synthetic-key", patientId: "p" });

/** Plainly fake text typed beside a code: a name, a date, a place. */
const PLANTED = {
  serviceText: "ZZSVCTEXT Zzcodedname",
  serviceAltText: "ZZSVCALT 19000101",
  specimenText: "ZZSPECTEXT Zzcodedplace",
  observationText: "ZZOBSTEXT Zzcodedname",
  valueText: "ZZVALTEXT Zzcodeddoc",
  valueAltText: "ZZVALALT Zzcodedplace",
  valueOriginal: "ZZVALORIG seen 19000102",
  secondValueText: "ZZVALTWO Zzcodedname",
  unitText: "ZZUNITTEXT Zzcodeddoc",
  raceText: "ZZRACETEXT Zzcodedname",
  allergenText: "ZZALLERGEN Zzcodedplace",
  escapedText: "ZZESC",
} as const;

/** One ORU message carrying text beside codes at a field, a component and in repetitions. */
const WIRE = [
  "MSH|^~\\&|ZZAPP|ZZFAC|ZZRCV|ZZRFAC|20200101||ORU^R01|ZZMSG1|P|2.5.1",
  `PID|1||ZZMRN002^^^HOSP^MR||ZZLABFAMILY^ZZLABGIVEN||19850302|F||2106-3^${PLANTED.raceText}^CDCREC`,
  `AL1|1|DA|ZZALG1^${PLANTED.allergenText}^ZZLOCAL`,
  `OBR|1|ZZPL1|ZZFL1|ZZSVC1^${PLANTED.serviceText}^ZZLOCAL^ZZALT1^${PLANTED.serviceAltText}^ZZALTSYS|||||||||||ZZSPC&${PLANTED.specimenText}&ZZLOCAL`,
  `OBX|1|CWE|ZZOBS1^${PLANTED.observationText}^LN||ZZV1^${PLANTED.valueText}^ZZLOCAL^ZZV1A^${PLANTED.valueAltText}^ZZALTSYS^^^${PLANTED.valueOriginal}~ZZV2^${PLANTED.secondValueText}^ZZLOCAL|ZZU1^${PLANTED.unitText}^UCUM|||||F`,
  `OBX|2|CE|ZZOBS2^ZZ\\T\\${PLANTED.escapedText}^LN||ZZV3^ZZSYNTH^ZZLOCAL||||||F`,
].join("\r");

/** Run the string entry point. */
function run(options: Parameters<typeof deidentifyHl7String>[1] = {}) {
  return deidentifyHl7String(WIRE, { context: ctx, ...options });
}

const RESEARCH = defineDeidPolicy({ name: "synthetic-coded-text-research" });

describe("the text of every kept coded element is removed, and its codes kept", () => {
  it.each([
    ["the default", {}],
    ["Safe Harbor", profileOptions(SAFE_HARBOR_PROFILE, ctx)],
    ["the Limited Data Set", profileOptions(LIMITED_DATA_SET_PROFILE, ctx)],
  ])("under %s, no planted text reaches the wire", (_name, options) => {
    const { hl7, manifest, unexaminedResiduals } = run(options);
    for (const planted of Object.values(PLANTED)) expect(hl7).not.toContain(planted);
    for (const code of ["ZZSVC1", "ZZALT1", "ZZSPC", "ZZOBS1", "ZZV1", "ZZV1A", "ZZV2", "ZZU1"]) {
      expect(hl7).toContain(code);
    }
    for (const code of ["2106-3", "ZZALG1", "ZZV3", "ZZOBS2"]) expect(hl7).toContain(code);
    expect(hl7).toContain("ZZALTSYS");
    const audit = JSON.stringify({ manifest, unexaminedResiduals });
    for (const planted of Object.values(PLANTED)) expect(audit).not.toContain(planted);
  });

  it("keeps each code and its coding system at its own component", () => {
    const out = parseHL7(run().hl7);
    const obr = out.allSegments().find((seg) => seg.type === "OBR");
    expect(obr?.field(4).repetitions[0]?.components.map((c) => c.subcomponents.join("&"))).toEqual([
      "ZZSVC1",
      "",
      "ZZLOCAL",
      "ZZALT1",
      "",
      "ZZALTSYS",
    ]);
    expect(obr?.field(15).repetitions[0]?.components[0]?.subcomponents).toEqual([
      "ZZSPC",
      "",
      "ZZLOCAL",
    ]);
  });

  it("records one removed row per text component, at its own position", () => {
    const rows = run().manifest.filter(
      (m) => m.code === DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_REMOVED,
    );
    expect(rows.map((m) => m.locus)).toEqual([
      "PID-10[0].2",
      "AL1-3[0].2",
      "OBR-4[0].2",
      "OBR-4[0].5",
      "OBR-15[0].1.2",
      "OBX-3[0].2",
      "OBX-5[0].2",
      "OBX-5[0].5",
      "OBX-5[0].9",
      "OBX-5[1].2",
      "OBX-6[0].2",
      "OBX[1]-3[0].2",
      "OBX[1]-5[0].2",
    ]);
    expect(rows.every((m) => m.disposition === "removed" && m.transform === "redact")).toBe(true);
  });

  it("leaves an OBX-5 that OBX-2 does not type as a coded element to its own rule", () => {
    const wire = WIRE.replace("OBX|2|CE|", "OBX|2|NM|").replace("ZZV3^ZZSYNTH^ZZLOCAL", "42");
    const { hl7 } = deidentifyHl7String(wire, { context: ctx });
    expect(hl7).toContain("|42|");
  });
});

describe("keepDisplayText keeps it, under a policy that does not claim the label", () => {
  it("keeps every text component as it arrived and records each keep", () => {
    const { hl7, manifest } = run({ policy: RESEARCH, keepDisplayText: true });
    for (const [key, planted] of Object.entries(PLANTED)) {
      if (key !== "escapedText") expect(hl7).toContain(planted);
    }
    expect(hl7).toContain(`ZZ\\T\\${PLANTED.escapedText}`);
    const kept = manifest.filter(
      (m) => m.code === DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_RETAINED,
    );
    expect(kept).toHaveLength(13);
  });

  it("is refused under a policy named safe-harbor", () => {
    let thrown: unknown;
    try {
      run({ keepDisplayText: true });
    } catch (err) {
      thrown = err;
    }
    expect((thrown as DeidError).code).toBe(FATAL_CODES.DEID_POLICY_INVALID);
  });
});

describe("an escape in a text subcomponent", () => {
  it("is removed with its escape, so the raw bytes are never written back", () => {
    const wire = [
      "MSH|^~\\&|ZZAPP|ZZFAC|ZZRCV|ZZRFAC|20200101||ORU^R01|ZZMSG2|P|2.5.1",
      "OBR|1|ZZPL2|ZZFL2|ZZSVC2^^ZZLOCAL|||||||||||ZZSPC2&ZZ\\X41\\ZZOVERLAY&ZZLOCAL",
    ].join("\r");
    const { hl7 } = deidentifyHl7String(wire, { context: ctx });
    expect(hl7).not.toContain("ZZOVERLAY");
    expect(hl7).not.toContain("\\X41\\");
    expect(hl7).toContain("ZZSPC2&&ZZLOCAL");
  });
});

describe("the applier", () => {
  it("writes nothing at a coordinate the message does not hold, and keeps a retained one", () => {
    const msg = parseHL7(WIRE);
    const obr = msg.allSegments().find((seg) => seg.type === "OBR");
    const segIndex = obr?.absoluteIndex ?? -1;
    const removed = { path: "x", kind: "unknown", value: null, disposition: "removed" } as const;
    const coords = [
      { segIndex, field: 4, rep: 5, edit: "coded-text", component: 2 },
      { segIndex, field: 4, rep: 0, edit: "coded-text" },
      { segIndex, field: 4, rep: 0, edit: "coded-text", component: 40 },
      { segIndex, field: 15, rep: 0, edit: "coded-text", component: 1, subcomponent: 9 },
      { segIndex, field: 15, rep: 0, edit: "coded-text", component: 40, subcomponent: 2 },
    ] as const;
    const out = applyHl7(
      msg,
      coords.map(() => removed),
      coords,
    );
    expect(out.toString()).toBe(msg.toString());
    const kept = applyHl7(
      msg,
      [{ path: "x", kind: "unknown", value: "", disposition: "retained" }],
      [{ segIndex, field: 4, rep: 0, edit: "coded-text", component: 2 }],
    );
    expect(kept.toString()).toBe(msg.toString());
  });
});

describe("the enumeration and the output check", () => {
  it("covers every segment the pass can hand through, and the mapped ones", () => {
    expect([...HL7_CODED_LOCI_DOMAIN].filter((s) => HL7_CODED_LOCI[s] === undefined)).toEqual([]);
  });

  it("hands the engine no value", () => {
    const { loci } = extractHl7Loci(parseHL7(WIRE));
    const display = loci.filter((l) => l.displayText === true);
    expect(display).toHaveLength(13);
    expect(display.every((l) => l.value === "")).toBe(true);
  });

  it("refuses a message that still holds coded text, naming no value", () => {
    let thrown: unknown;
    try {
      assertNoCodedText(parseHL7(WIRE));
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeInstanceOf(DeidError);
    expect((thrown as DeidError).code).toBe(FATAL_CODES.DEID_OUTPUT_INVALID);
    for (const planted of Object.values(PLANTED)) {
      expect((thrown as DeidError).message).not.toContain(planted);
    }
  });

  it("accepts a message whose coded elements carry codes only", () => {
    expect(() => {
      assertNoCodedText(parseHL7(run().hl7));
    }).not.toThrow();
  });
});

describe("which positions the rule reads, and which it leaves to another rule", () => {
  const msh = "MSH|^~\\&|ZZAPP|ZZFAC|ZZRCV|ZZRFAC|20200101||ORU^R01|ZZMSG3|P|2.5.1";
  const rows = (wire: string): string[] =>
    deidentifyHl7String(wire, { context: ctx })
      .manifest.filter((m) => m.code === DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_REMOVED)
      .map((m) => m.locus);

  it("leaves a field the locus map or the carve-out table acts on whole to that rule", () => {
    const wire = [
      msh,
      "PID|1||ZZMRN002^^^HOSP^MR||ZZLABFAMILY^ZZLABGIVEN^^^^^^^ZZC&ZZCTXTEXT&L||19850302|F",
      "PV1|1|I|||||||||||||||||ZZVISIT^^^^VN^^^^ZZJ&ZZJURTEXT&L",
    ].join("\r");
    expect(rows(wire)).toEqual([]);
    const { hl7 } = deidentifyHl7String(wire, { context: ctx });
    expect(hl7).not.toContain("ZZCTXTEXT");
    expect(hl7).not.toContain("ZZJURTEXT");
  });

  it("reads OBX-5 only in an OBX, whatever another segment's second field says", () => {
    const wire = [msh, "AL1|1|CE|ZZA1^^L||ZZREACTION^ZZSECOND"].join("\r");
    expect(rows(wire)).toEqual([]);
    expect(deidentifyHl7String(wire, { context: ctx }).hl7).toContain("ZZREACTION^ZZSECOND");
  });

  it("reads OBX-2 whatever its case, and a CE value's ninth component as text", () => {
    const wire = [
      msh,
      "OBX|1|cwe|ZZO1^^LN||ZZV1^ZZLOWERTEXT^L||||||F",
      "OBX|2|CE|ZZO2^^LN||ZZV2^^L^^^^^^ZZNINTH||||||F",
    ].join("\r");
    expect(rows(wire)).toEqual(["OBX-5[0].2", "OBX[1]-5[0].9"]);
    const { hl7 } = deidentifyHl7String(wire, { context: ctx });
    expect(hl7).not.toContain("ZZLOWERTEXT");
    expect(hl7).not.toContain("ZZNINTH");
  });

  it("orders the rows of one field by repetition, then component and subcomponent", () => {
    const wire = [msh, "OBR|1|ZZP|ZZF|ZZS^^L|||||||||||ZZA&ZZT1&L^ZZB&ZZT2&L~ZZC&ZZT3&L"].join(
      "\r",
    );
    expect(rows(wire)).toEqual(["OBR-15[0].1.2", "OBR-15[0].2.2", "OBR-15[1].1.2"]);
  });
});

describe("the refusal's message", () => {
  it("names the datatype and that nothing is returned, and no value", () => {
    let thrown: unknown;
    try {
      assertNoCodedText(parseHL7(WIRE));
    } catch (err) {
      thrown = err;
    }
    expect((thrown as DeidError).message).toBe(
      "the text of a coded element (CE or CWE) was found in this run's HL7 v2 output after the " +
        "pass removed every one it reached; no de-identified message is returned for output that " +
        "still holds that free text",
    );
  });
});

describe("every text component of every coded datatype, whatever version the message names", () => {
  const msh = (version: string): string =>
    `MSH|^~\\&|ZZAPP|ZZFAC|ZZRCV|ZZRFAC|20200101||ORU^R01|ZZMSG4|P|${version}`;
  /** A coded value with text at components 2, 5, 9 and 11, and a code at every other. */
  const coded = (tag: string): string =>
    `${tag}C1^${tag}T2^L^${tag}C4^${tag}T5^L^V7^V8^${tag}T9^${tag}C10^${tag}T11^L`;
  const texts = (tag: string): string[] => ["T2", "T5", "T9", "T11"].map((t) => `${tag}${t}`);
  const codes = (tag: string): string[] => ["C1", "C4", "C10"].map((c) => `${tag}${c}`);

  it.each(["2.5.1", "2.7", "2.3"])(
    "removes 2, 5, 9 and 11 from CE fields under MSH-12 %s",
    (version) => {
      const wire = [
        msh(version),
        `AL1|1|DA|${coded("ZZAL")}`,
        `DG1|1||${coded("ZZDG")}`,
        `OBR|1|||${coded("ZZOB")}`,
        `OBX|1|NM|${coded("ZZOX")}||42||||||F`,
        `NTE|1|L||${coded("ZZNT")}`,
      ].join("\r");
      const { hl7 } = deidentifyHl7String(wire, { context: ctx });
      for (const tag of ["ZZAL", "ZZDG", "ZZOB", "ZZOX", "ZZNT"]) {
        for (const text of texts(tag)) expect(hl7).not.toContain(text);
        for (const code of codes(tag)) expect(hl7).toContain(code);
      }
    },
  );

  it.each(["CNE", "CF", "CE", "CWE"])("removes the text of an OBX-5 typed %s", (valueType) => {
    const wire = [msh("2.5.1"), `OBX|1|${valueType}|ZZO^^LN||${coded("ZZVX")}||||||F`].join("\r");
    const { hl7 } = deidentifyHl7String(wire, { context: ctx });
    for (const text of texts("ZZVX")) expect(hl7).not.toContain(text);
    for (const code of codes("ZZVX")) expect(hl7).toContain(code);
  });

  it("removes the text of a CNE field the table names", () => {
    const orc = ["ORC", "NW", ...Array.from({ length: 28 }, () => ""), coded("ZZOR")].join("|");
    const { hl7 } = deidentifyHl7String([msh("2.5.1"), orc].join("\r"), { context: ctx });
    for (const text of texts("ZZOR")) expect(hl7).not.toContain(text);
  });

  it("removes a kept identifier's coded jurisdiction text under a retention class", () => {
    const wire = [msh("2.5.1"), "PV1|1|I|||||||||||||||||ZZVISIT^^^^VN^^^^ZZJ&ZZJURTEXT&L"].join(
      "\r",
    );
    const { hl7 } = deidentifyHl7String(wire, profileOptions(LIMITED_DATA_SET_PROFILE, ctx));
    expect(hl7).toContain("ZZVISIT");
    expect(hl7).not.toContain("ZZJURTEXT");
  });

  it("checks the output by a wider rule than the removal's: a mapped field too", () => {
    let thrown: unknown;
    try {
      assertNoCodedText(
        parseHL7([msh("2.5.1"), "PID|1||ZZMRN002^^^HOSP^MR^^^^ZZJ&ZZPIDJUR&L"].join("\r")),
      );
    } catch (err) {
      thrown = err;
    }
    expect((thrown as DeidError).code).toBe(FATAL_CODES.DEID_OUTPUT_INVALID);
  });
});

describe("a segment the enumeration does not cover", () => {
  it("has no coded text position to remove", () => {
    const msg = parseHL7(
      "MSH|^~\\&|ZZAPP|ZZFAC|ZZRCV|ZZRFAC|20200101||ORU^R01|ZZMSG5|P|2.5.1\rZPI|ZZC^ZZT^L",
    );
    const zpi = msg.allSegments().find((seg) => seg.type === "ZPI");
    expect(zpi === undefined ? undefined : codedTextPositions(zpi, "ZPI")).toEqual([]);
  });
});

describe("repetitions of a kept identifier, one replaced and one kept", () => {
  it("removes the coded text of the kept one, and leaves the replaced one to its own rule", () => {
    const wire = [
      "MSH|^~\\&|ZZAPP|ZZFAC|ZZRCV|ZZRFAC|20200101||ADT^A03|ZZMSG6|P|2.5.1",
      "PV1|1|I|||||||||||||||||ZZMRN002^^^HOSP^MR^^^^ZZJ&ZZJURONE&L~ZZVISIT^^^^VN^^^^ZZJ&ZZJURTWO&L",
    ].join("\r");
    const { hl7, manifest } = deidentifyHl7String(
      wire,
      profileOptions(LIMITED_DATA_SET_PROFILE, ctx),
    );
    expect(hl7).not.toContain("ZZJURONE");
    expect(hl7).not.toContain("ZZJURTWO");
    expect(
      manifest
        .filter((m) => m.code === DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_REMOVED)
        .map((m) => m.locus),
    ).toEqual(["PV1-19[1].9.2"]);
  });

  it("checks an OBX-5 typed CNE in the output too", () => {
    let thrown: unknown;
    try {
      assertNoCodedText(
        parseHL7(
          [
            "MSH|^~\\&|ZZAPP|ZZFAC|ZZRCV|ZZRFAC|20200101||ORU^R01|ZZMSG7|P|2.5.1",
            "OBX|1|CNE|ZZO^^LN||ZZV^ZZCNETEXT^L||||||F",
          ].join("\r"),
        ),
      );
    } catch (err) {
      thrown = err;
    }
    expect((thrown as DeidError).code).toBe(FATAL_CODES.DEID_OUTPUT_INVALID);
  });
});
