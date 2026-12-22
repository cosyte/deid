/**
 * Tests for `scripts/phi-scan.ts`: the shared PHI-scan engine from `@cosyte/script-utils`, run
 * with this package's `deid-fields` plug-in.
 *
 * What is tested here is what this repository adds: the HL7 v2, C-CDA, X12 and NCPDP Telecom
 * field rules, the literal view of a source file, the two floor rules the engine is looser on,
 * the line a finding names, and the scope. Most cases call the plug-in in-process, the way the
 * engine calls it. The engine's own machinery (the walk and the index union, the refusals,
 * `--allow-fixture`, the report) is tested in the engine's package; the cases at the end run the
 * real scanner in a scratch repository to check that it is wired in here.
 *
 * NO VIOLATOR IS WRITTEN AS A LITERAL IN THIS FILE. This file is inside the scan, so every
 * identity below is assembled from parts at run time, no segment id is spelled next to its field
 * separator, and the floor's SSN and email shapes are built from pieces joined on separators named
 * by code point. A document a case builds carries a `${...}` substitution site at each PHI
 * position in the source and the value only at run time. Every value is invented.
 */

import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  decodeSourceLiterals,
  isSourceLiteralContainer,
  type AllowList,
  type PhiFinding,
} from "@cosyte/script-utils/phi-scan";
import fc from "fast-check";
import { afterAll, describe, expect, it } from "vitest";

import {
  ccdaHeaderValues,
  decodeLiteral,
  deidFieldDetector,
  emailMatches,
  isStagedReadable,
  isWalkReadable,
  lineIndex,
  SCAN_ROOTS,
} from "../../scripts/phi-scan.js";
import { checkProperty } from "../_helpers/property.js";
import { ON_WINDOWS } from "../_helpers/runtime.js";

const REPO_ROOT = process.cwd();
const SCANNER = join(REPO_ROOT, "scripts", "phi-scan.ts");
const ALLOW_LIST = join(REPO_ROOT, "scripts", "phi-allow-list.txt");
/**
 * tsx's command-line entry, read from the `bin` field of its `package.json` and started with this
 * runtime. The `node_modules/.bin/tsx` launcher is a `.cmd` file on Windows, which only a shell
 * starts.
 */
const TSX_MANIFEST = createRequire(import.meta.url).resolve("tsx/package.json");
const TSX_CLI = join(
  dirname(TSX_MANIFEST),
  (JSON.parse(readFileSync(TSX_MANIFEST, "utf8")) as { bin: string }).bin,
);

// ---------------------------------------------------------------------------
// Invented values, assembled
// ---------------------------------------------------------------------------

const HYPHEN = String.fromCharCode(45);
const AT = String.fromCharCode(64);
const BAR = String.fromCharCode(124);
const CR = "\r";
const FS = String.fromCharCode(0x1c);
const RS = String.fromCharCode(0x1e);

const V = {
  fam: ["Quibble", "worth"].join(""),
  giv: ["Rosa", "linde"].join(""),
  fam2: ["Zan", "thorpe"].join(""),
  giv2: ["Meri", "beth"].join(""),
  dob: ["1962", "05", "11"].join(""),
  mrn: ["4821", "093"].join(""),
  street: ["4821", " Nonesuch", " Lane"].join(""),
  city: ["Glimmer", "ton"].join(""),
  ssn: ["412", "00", "3344"].join(HYPHEN),
  ssnDeclared: ["900", "00", "0001"].join(HYPHEN),
  email: ["a.patient", "clinic-records.invalid"].join(AT),
  emailDeclared: ["desk", "clinic-a.invalid"].join(AT),
} as const;

/** Declarations the committed allow-list already carries. */
const DECLARED = { fam: "ZZFAMILY", giv: "ZZGIVEN", dob: "19900215", id: "900000042" } as const;

/** An HL7 v2 segment: the id and its fields from 1. */
function seg(id: string, ...fields: string[]): string {
  return [id, ...fields].join(BAR);
}

/** A segment with `values` at the given field numbers and every other field empty. */
function segAt(id: string, values: Record<number, string>): string {
  const max = Math.max(...Object.keys(values).map(Number));
  const fields = Array.from({ length: max }, (_, i) => values[i + 1] ?? "");
  return seg(id, ...fields);
}

const MSH = seg("MSH", "^~\\&", "SEND", "FAC", "RECV", "FAC", "20260101", "", "ADT^A01", "M1", "P");

const PID_DIRTY = segAt("PID", {
  1: "1",
  3: `${V.mrn}^^^H^MR`,
  5: `${V.fam}^${V.giv}`,
  7: V.dob,
});
const PID_DIRTY_PLACES = ["PID-3.1", "PID-5.1", "PID-5.2", "PID-7.1"];

// ---------------------------------------------------------------------------
// Driving the plug-in the way the engine does
// ---------------------------------------------------------------------------

/** The committed allow-list plus `extra` lines, read with the engine's grammar for these tags. */
function allowList(extra: readonly string[] = []): AllowList {
  const allow: AllowList = {
    names: new Set(),
    dobs: new Set(),
    ids: new Set(),
    emailDomains: new Set(),
    addresses: new Set(),
    cities: new Set(),
    zips: new Set(),
    phones: new Set(),
    emails: new Set(),
    fileEmails: new Map(),
    personNames: new Set(),
    personNamePrefixes: new Set(),
    dates: new Set(),
  };
  const lines = [...readFileSync(ALLOW_LIST, "utf8").split(/\r?\n/), ...extra];
  for (const raw of lines) {
    const line = raw.trim();
    if (line.length === 0 || line.startsWith("#")) continue;
    const [tag = "", ...rest] = line.split(/\s+/);
    const value = rest.join(" ");
    if (tag === "NAME") allow.names.add(value.toUpperCase());
    else if (tag === "DOB") allow.dobs.add(value);
    else if (tag === "ID") allow.ids.add(value.toUpperCase());
    else if (tag === "EMAILDOMAIN") allow.emailDomains.add(value.toLowerCase());
    else if (tag === "ADDR" || tag === "ADDRESS") allow.addresses.add(value.toLowerCase());
    else if (tag === "CITY") allow.cities.add(value.toUpperCase());
    else if (tag === "EMAIL" && rest.length === 1) allow.emails.add(value.toLowerCase());
    else if (tag === "EMAIL" && rest.length === 2) {
      const set = allow.fileEmails.get(rest[0] ?? "") ?? new Set<string>();
      set.add((rest[1] ?? "").toLowerCase());
      allow.fileEmails.set(rest[0] ?? "", set);
    }
  }
  return allow;
}

/** The plug-in's findings on one file: its raw view, then the engine's decoded view of a source. */
function detect(path: string, text: string, extra: readonly string[] = []): PhiFinding[] {
  const detector = deidFieldDetector({ decodeSourceLiterals, isSourceLiteralContainer });
  const allow = allowList(extra);
  const found = [...detector.detect({ path, text, bytes: Buffer.from(text), allow })];
  if (isSourceLiteralContainer(path)) {
    const decoded = decodeSourceLiterals(text);
    if (decoded !== text) {
      found.push(...detector.detect({ path, text: decoded, bytes: Buffer.from(decoded), allow }));
    }
  }
  return found;
}

/** The places found, sorted. */
function places(found: readonly PhiFinding[]): string[] {
  return found.map((f) => f.place).sort();
}

/** The `place rule` pairs found, sorted. */
function rules(found: readonly PhiFinding[]): string[] {
  return found.map((f) => `${f.place} ${f.rule}`).sort();
}

// ---------------------------------------------------------------------------
// HL7 v2
// ---------------------------------------------------------------------------

describe("deid-fields: HL7 v2", () => {
  const fixture = "test/fixtures/a.hl7";

  it("reads every listed component of the patient, relative, guarantor and insured fields", () => {
    const text = [
      MSH,
      segAt("PID", {
        2: "EXT1",
        3: V.mrn,
        4: "ALT1",
        5: `${V.fam}^${V.giv}^${V.giv2}`,
        6: `${V.fam2}^${V.giv}`,
        7: V.dob,
        9: `${V.fam2}^${V.giv2}`,
        11: `${V.street}^^${V.city}`,
        12: "CNTY",
        13: `${V.mrn}^^^${V.mrn}`,
        14: V.mrn,
        18: "ACCT1",
        19: V.mrn,
        20: "DL1",
        21: "MOM1",
        23: V.city,
        29: V.dob,
      }),
      segAt("NK1", {
        2: `${V.fam}^${V.giv}`,
        4: `${V.street}^^${V.city}`,
        5: V.mrn,
        6: V.mrn,
        30: `${V.fam}^${V.giv}`,
        31: V.mrn,
        32: `${V.street}^^${V.city}`,
        33: "NK1ID",
        37: V.mrn,
      }),
      segAt("GT1", {
        2: "GT1ID",
        3: `${V.fam}^${V.giv}`,
        4: `${V.fam}^${V.giv}`,
        5: `${V.street}^^${V.city}`,
        6: V.mrn,
        7: V.mrn,
        8: V.dob,
        12: V.mrn,
        19: "EMP1",
      }),
      segAt("IN1", {
        8: "GRP1",
        16: `${V.fam}^${V.giv}`,
        18: V.dob,
        19: `${V.street}^^${V.city}`,
        36: "POL1",
        49: "INS1",
      }),
      segAt("IN2", {
        2: "EMP2",
        3: `${V.fam}^${V.giv}`,
        6: "MCR1",
        7: V.fam,
        8: `${V.fam}^${V.giv}`,
        61: "MEM1",
        63: V.mrn,
      }),
    ].join(CR);
    const found = detect(fixture, text);
    expect(new Set(found.map((f) => f.rule))).toEqual(new Set(["phi-field"]));
    expect(places(found)).toEqual(
      [
        ...["PID-2.1", "PID-3.1", "PID-4.1", "PID-5.1", "PID-5.2", "PID-5.3", "PID-6.1"],
        ...["PID-6.2", "PID-7.1", "PID-9.1", "PID-9.2", "PID-11.1", "PID-11.3", "PID-12.1"],
        ...["PID-13.1", "PID-13.4", "PID-14.1", "PID-18.1", "PID-19.1", "PID-20.1", "PID-21.1"],
        ...["PID-23.1", "PID-29.1"],
        ...["NK1-2.1", "NK1-2.2", "NK1-4.1", "NK1-4.3", "NK1-5.1", "NK1-6.1", "NK1-30.1"],
        ...["NK1-30.2", "NK1-31.1", "NK1-32.1", "NK1-32.3", "NK1-33.1", "NK1-37.1"],
        ...["GT1-2.1", "GT1-3.1", "GT1-3.2", "GT1-4.1", "GT1-4.2", "GT1-5.1", "GT1-5.3"],
        ...["GT1-6.1", "GT1-7.1", "GT1-8.1", "GT1-12.1", "GT1-19.1"],
        ...["IN1-8.1", "IN1-16.1", "IN1-16.2", "IN1-18.1", "IN1-19.1", "IN1-19.3", "IN1-36.1"],
        ...["IN1-49.1"],
        ...["IN2-2.1", "IN2-3.1", "IN2-3.2", "IN2-6.1", "IN2-7.1", "IN2-8.1", "IN2-8.2"],
        ...["IN2-61.1", "IN2-63.1"],
      ].sort(),
    );
  });

  it("passes a message whose every value is declared", () => {
    const pid = segAt("PID", {
      3: `${DECLARED.id}^^^H^MR`,
      5: `${DECLARED.fam}^${DECLARED.giv}`,
      7: DECLARED.dob,
    });
    expect(detect(fixture, [MSH, pid].join(CR))).toEqual([]);
    expect(detect(fixture, [MSH, PID_DIRTY].join(CR), [`NAME ${V.fam}`])).toHaveLength(3);
  });

  it("reads a header-less segment, custom delimiters, and ignores an MSH named in prose", () => {
    expect(places(detect(fixture, `${PID_DIRTY}\n`))).toEqual(PID_DIRTY_PLACES);
    const custom = [
      "MSH#!~\\&#SEND#FAC",
      ["PID", "1", "", `${V.mrn}!!!H!MR`, "", `${V.fam}!${V.giv}`, "", V.dob].join("#"),
    ].join(CR);
    expect(places(detect(fixture, custom))).toEqual(PID_DIRTY_PLACES);
    const prose = `See MSH-9 for the type.\n${[MSH, PID_DIRTY].join(CR)}`;
    expect(places(detect(fixture, prose))).toEqual(PID_DIRTY_PLACES);
  });

  it("does not read a lowercase segment id, or a segment behind a comment marker", () => {
    expect(detect(fixture, [MSH, PID_DIRTY.toLowerCase()].join(CR))).toEqual([]);
    expect(detect("test/a.test.ts", `/**\n * ${PID_DIRTY}\n */\n`)).toEqual([]);
  });

  it("reads each repetition, the first subcomponent, and keeps an escape inside the value", () => {
    const pid = segAt("PID", {
      5: `${DECLARED.fam}^${DECLARED.giv}~${V.fam}^${DECLARED.giv}`,
      6: `${DECLARED.fam}&${V.fam}^${DECLARED.giv}`,
      9: `${DECLARED.fam}\\T\\${V.fam}^${DECLARED.giv}`,
    });
    expect(places(detect(fixture, [MSH, pid].join(CR)))).toEqual(["PID-5.1", "PID-9.1"]);
  });

  it("is cleared by NAME, ID and DOB lines only, never by an ADDRESS or ADDR line", () => {
    const pid = segAt("PID", { 11: `${V.street}^^${DECLARED.fam}` });
    const message = [MSH, pid].join(CR);
    expect(places(detect(fixture, message))).toEqual(["PID-11.1"]);
    expect(places(detect(fixture, message, [`ADDRESS ${V.street}`]))).toEqual(["PID-11.1"]);
    expect(places(detect(fixture, message, [`ADDR ${V.street}`]))).toEqual(["PID-11.1"]);
    expect(detect(fixture, message, [`ID ${V.street}`])).toEqual([]);
  });

  it("skips a whole substitution site and reads anything more than one", () => {
    const source = [
      "const t = { a: 1 };",
      `const m = "${segAt("PID", { 5: "${t.fam}^${t.giv}", 7: '${"x"}' })}";`,
    ].join("\n");
    expect(places(detect("test/a.test.ts", source))).toEqual(["PID-7.1"]);
  });
});

// ---------------------------------------------------------------------------
// The literal view and the line a finding names
// ---------------------------------------------------------------------------

/** A message as a double-quoted TypeScript literal: backslashes doubled, CR spelled as an escape. */
function asLiteral(message: string): string {
  return message.replaceAll("\\", "\\\\").replaceAll(CR, "\\r");
}

describe("deid-fields: the literal view of a source", () => {
  const path = "test/hl7/case.test.ts";

  it("reads a message spelled in one literal with escaped CRs, at the literal's line", () => {
    const source = `import x from "y";\n\nconst m = "${asLiteral([MSH, PID_DIRTY].join(CR))}";\n`;
    const found = detect(path, source);
    expect(places(found)).toEqual(PID_DIRTY_PLACES);
    expect(new Set(found.map((f) => f.line))).toEqual(new Set([3]));
  });

  it("reads a message concatenated from literals, and an indented template literal", () => {
    const concat = `const m =\n  "${asLiteral(MSH)}\\r" +\n  "${asLiteral(PID_DIRTY)}";\n`;
    const found = detect(path, concat);
    expect(places(found)).toEqual(PID_DIRTY_PLACES);
    expect(new Set(found.map((f) => f.line))).toEqual(new Set([3]));
    const template = `function f() {\n  return \`${asLiteral(MSH)}\n    ${PID_DIRTY}\n  \`;\n}\n`;
    const tFound = detect(path, template);
    expect(places(tFound)).toEqual(PID_DIRTY_PLACES);
    expect(new Set(tFound.map((f) => f.line))).toEqual(new Set([3]));
  });

  it("reads a literal in any file, not only a source", () => {
    const json = `{\n  "m": "${asLiteral([MSH, PID_DIRTY].join(CR))}"\n}\n`;
    const found = detect("test/fixtures/capture.json", json);
    expect(places(found)).toEqual(PID_DIRTY_PLACES);
    expect(new Set(found.map((f) => f.line))).toEqual(new Set([2]));
  });

  it("does not report what the raw view already found a second time", () => {
    // The closing quote on a line of its own, so the raw view reads the same values.
    const text = `const m = \`${[MSH, PID_DIRTY].join("\n").replaceAll("\\", "\\\\")}\n\`;\n`;
    expect(places(detect(path, text))).toEqual(PID_DIRTY_PLACES);
  });

  it("reads nothing from the engine's own decoded view of a source", () => {
    const detector = deidFieldDetector({ decodeSourceLiterals, isSourceLiteralContainer });
    const allow = allowList();
    // An escaped quote in a literal: the engine's decoding of the whole file would let the name
    // run past it into the next literal, which the literal view does not.
    const source = `const m = "${asLiteral([MSH, segAt("PID", { 5: `O\\"${DECLARED.fam}^${DECLARED.giv}` })].join(CR))}";\n`;
    const raw = detector.detect({ path, text: source, bytes: Buffer.from(source), allow });
    const decoded = decodeSourceLiterals(source);
    expect(decoded).not.toBe(source);
    const second = detector.detect({ path, text: decoded, bytes: Buffer.from(decoded), allow });
    expect(second).toEqual([]);
    // A different file after it is read in full again.
    const next = detector.detect({
      path: "test/fixtures/b.hl7",
      text: [MSH, PID_DIRTY].join(CR),
      bytes: Buffer.alloc(0),
      allow,
    });
    expect(places(next)).toEqual(PID_DIRTY_PLACES);
    expect(places(raw)).toEqual(["PID-5.1"]);
  });
});

describe("deid-fields: escapes as JavaScript reads them", () => {
  const path = "test/hl7/case.test.ts";
  const BACKSLASH = String.fromCharCode(92);

  it("reads a message whose separators are spelled as code point escapes", () => {
    const spelled = asLiteral([MSH, PID_DIRTY].join(CR)).replaceAll(BAR, `${BACKSLASH}u{7c}`);
    const found = detect(path, `const m = "${spelled}";\n`);
    expect(places(found)).toEqual(PID_DIRTY_PLACES);
    expect(new Set(found.map((f) => f.line))).toEqual(new Set([1]));
  });

  it("reports a declared SSN behind an escaped dash, and leaves an undeclared one to the engine", () => {
    const declared = V.ssnDeclared.replaceAll(HYPHEN, `${BACKSLASH}${HYPHEN}`);
    expect(detect(path, `x\nconst a = "${declared}";\n`, [`ID ${V.ssnDeclared}`])).toEqual([
      { place: "(ssn)", rule: "ssn", line: 2 },
    ]);
    const undeclared = V.ssn.replaceAll(HYPHEN, `${BACKSLASH}${HYPHEN}`);
    expect(detect(path, `const a = "${undeclared}";\n`)).toEqual([]);
  });

  it("reports a value once at its place and line, however each view spells it", () => {
    const pid = segAt("PID", { 5: `${V.fam}${BACKSLASH}T${BACKSLASH}${V.giv}^${DECLARED.giv}` });
    const found = detect(path, `const m = "${asLiteral([MSH, pid].join(CR))}";\n`);
    expect(found).toEqual([{ place: "PID-5.1", rule: "phi-field", line: 1 }]);
  });

  it("decodes a literal exactly as the engine decodes a source", () => {
    const piece = fc.oneof(
      fc.constantFrom(
        BACKSLASH,
        `${BACKSLASH}${BACKSLASH}`,
        "u",
        "x",
        "{",
        "}",
        "7c",
        "10FFFF",
        "110000",
        "0",
        "2d",
        "002D",
        "n",
        "r",
        "t",
        "b",
        "f",
        "v",
        HYPHEN,
        "a",
      ),
      fc.string({ unit: "binary-ascii", maxLength: 3 }),
    );
    checkProperty(
      "a literal decodes as the engine decodes it",
      fc.property(fc.array(piece, { maxLength: 24 }), (pieces) => {
        const raw = pieces.join("");
        expect(decodeLiteral(raw)).toBe(decodeSourceLiterals(raw));
      }),
    );
  });
});

describe("lineIndex", () => {
  it("counts CR LF, a lone CR and a lone LF as one line end each", () => {
    const text = "a\nbc\r\nd\re\r\r\nf";
    const lineOf = lineIndex(text);
    const lines = [...text].map((_, i) => lineOf(i));
    expect(lines).toEqual([1, 1, 2, 2, 2, 2, 3, 3, 4, 4, 5, 5, 6]);
    expect(lineIndex("")(0)).toBe(1);
    expect(lineOf(text.length)).toBe(6);
  });

  it("gives the same line in a file whatever its line ends", () => {
    for (const eol of ["\n", "\r\n", "\r"]) {
      const text = ["first", "second", PID_DIRTY, "last"].join(eol);
      const found = detect("test/fixtures/eol.txt", text);
      expect(places(found)).toEqual(PID_DIRTY_PLACES);
      expect(new Set(found.map((f) => f.line))).toEqual(new Set([3]));
    }
  });
});

// ---------------------------------------------------------------------------
// C-CDA, X12 and NCPDP Telecom
// ---------------------------------------------------------------------------

/** A C-CDA header around `patient`, and a body holding `body`. */
function cda(patient: string, body = ""): string {
  return [
    '<ClinicalDocument xmlns="urn:hl7-org:v3">',
    `<recordTarget><patientRole>${patient}</patientRole></recordTarget>`,
    `<component><structuredBody>${body}</structuredBody></component>`,
    "</ClinicalDocument>",
  ].join("\n");
}

/** One element with direct text. */
function el(name: string, text: string): string {
  return `<${name}>${text}</${name}>`;
}

describe("deid-fields: C-CDA", () => {
  const path = "test/fixtures/a.xml";

  it("reads the header name, address and birth time, and not a name in the body", () => {
    const patient = [
      `<addr>${el("streetAddressLine", V.street)}${el("city", V.city)}${el("county", V.city)}</addr>`,
      `<patient><name>${el("prefix", "Mx")}${el("given", V.giv)}${el("family", V.fam)}`,
      `${el("suffix", "III")}</name><birthTime value="${V.dob}"/></patient>`,
    ].join("\n");
    const found = detect(path, cda(patient, el("name", V.fam2)));
    expect(rules(found)).toEqual([
      "<city> address",
      "<county> address",
      "<family> name",
      "<given> name",
      "<prefix> name",
      "<streetAddressLine> address",
      "<suffix> name",
      "birthTime@value birth-date",
    ]);
    expect(found.find((f) => f.place === "birthTime@value")?.line).toBe(4);
  });

  it("needs the namespace, reads a prefixed element, and passes declared values", () => {
    const given = el("given", V.giv);
    expect(detect(path, `<ClinicalDocument>${given}</ClinicalDocument>`)).toEqual([]);
    const prefixed = `<cda:x xmlns:cda="urn:hl7-org:v3"><cda:given>${V.giv}</cda:given></cda:x>`;
    expect(places(detect(path, prefixed))).toEqual(["<given>"]);
    expect(detect(path, cda(el("given", DECLARED.giv)))).toEqual([]);
  });

  it("keeps an entity reference inside the value, and does not read a CDATA section", () => {
    const text = cda(
      `${el("given", `&#82;${V.giv}`)}${el("family", `${DECLARED.fam}&amp;${DECLARED.giv}`)}`,
    );
    expect(places(detect(path, text))).toEqual(["<family>", "<given>"]);
    expect(detect(path, cda(el("given", `<![CDATA[${V.giv}]]>`)))).toEqual([]);
  });
});

/** The C-CDA header elements the rules read, with their rule, as the plug-in lists them. */
const CCDA_RULES: readonly (readonly [string, string])[] = [
  ["given", "name"],
  ["family", "name"],
  ["prefix", "name"],
  ["suffix", "name"],
  ["name", "name"],
  ["streetAddressLine", "address"],
  ["city", "address"],
  ["county", "address"],
];

/** What the single patterns the C-CDA rules were first written as read in a header. */
function ccdaByPattern(
  header: string,
): { text: string; place: string; rule: string; at: number }[] {
  const out: { text: string; place: string; rule: string; at: number }[] = [];
  for (const [name, rule] of CCDA_RULES) {
    const re = new RegExp(`<(?:\\w+:)?${name}\\b[^>]*>([^<]*)</(?:\\w+:)?${name}>`, "g");
    for (const m of header.matchAll(re)) {
      out.push({ text: m[1] ?? "", place: `<${name}>`, rule, at: m.index });
    }
  }
  for (const m of header.matchAll(/<(?:\w+:)?birthTime\b[^>]*\bvalue="([^"]*)"/g)) {
    out.push({ text: m[1] ?? "", place: "birthTime@value", rule: "birth-date", at: m.index });
  }
  return out;
}

describe("deid-fields: C-CDA, read in linear time", () => {
  it("reads exactly what the single patterns read, value, place and offset", () => {
    const piece = fc.constantFrom(
      "<",
      ">",
      "</",
      '"',
      " ",
      ":",
      "=",
      "x",
      "_",
      "\n",
      "v3:",
      "given",
      "given:",
      "family",
      "name",
      "birthTime",
      'value="',
      'xvalue="',
      // Each tag split where it is written, so this file reads clean.
      ["<", "given>"].join(""),
      ["</", "given>"].join(""),
      ["<", "v3:given>"].join(""),
      ["</", "v3:given>"].join(""),
      ["<birth", 'Time value="'].join(""),
      "/>",
    );
    checkProperty(
      "C-CDA header values match the single patterns",
      fc.property(fc.array(piece, { maxLength: 40 }), (pieces) => {
        const header = pieces.join("");
        expect(ccdaHeaderValues(header)).toEqual(ccdaByPattern(header));
      }),
    );
  });
});

/** A 106-character ISA header with `*` elements and `~` segments. */
function isa(): string {
  const fields = ["ISA", "00", "".padEnd(10), "00", "".padEnd(10), "ZZ", "S".padEnd(15), "ZZ"];
  fields.push("R".padEnd(15), "260101", "1200", "^", "00501", "000000001", "0", "P", ":");
  return `${fields.join("*")}~`;
}

describe("deid-fields: X12", () => {
  const path = "test/fixtures/a.edi";
  const body = [
    ["NM1", "85", "2", V.fam2.toUpperCase(), "", "", "", "", "XX", "1234567893"],
    ["NM1", "IL", "1", V.fam.toUpperCase(), V.giv.toUpperCase(), "", "", "", "MI", V.mrn],
    ["N1", "QC", V.fam2, "", "ID1"],
    ["SBR", "P", "18", "GRP1", "GROUPNAME"],
    ["DMG", "D8", V.dob, "F"],
    ["REF", "SY", V.mrn],
    ["REF", "G1", V.mrn],
  ].map((e) => e.join("*"));
  const all = ["DMG-02", "N1-02", "N1-04", "NM1-03", "NM1-04", "NM1-09", "REF-02", "SBR-03"];

  it("reads the patient entity, the subscriber, the birth date and a PHI-qualified REF", () => {
    expect(isa()).toHaveLength(106);
    const found = detect(path, `${isa()}${body.join("~")}~`);
    expect(places(found)).toEqual([...all, "SBR-04"].sort());
  });

  it("reads a pretty-printed interchange, a hard-wrapped segment, and one after prose", () => {
    const pretty = `${isa()}\n${body.join("~\n")}~\n`;
    const found = detect(path, pretty);
    expect(places(found)).toContain("NM1-09");
    expect(found.find((f) => f.place === "DMG-02")?.line).toBe(6);
    const wrapped = `${isa()}${body.join("~")}~`.replace(`IL*1*`, "IL*1*\n");
    expect(places(detect(path, wrapped))).toContain("NM1-03");
    const prose = `an ISA-IEA envelope follows\n${isa()}${body.join("~")}~`;
    expect(places(detect(path, prose))).toContain("NM1-03");
  });

  it("reads an interchange whose header and segments sit in separate literals", () => {
    const source = `const w = (s: string) => "${isa()}" + s;\nconst m = w(\n  "${body[1] ?? ""}~"\n);\n`;
    const found = detect("test/x12/a.test.ts", source);
    expect(places(found)).toEqual(["NM1-03", "NM1-04", "NM1-09"]);
    expect(new Set(found.map((f) => f.line))).toEqual(new Set([3]));
  });
});

describe("deid-fields: NCPDP Telecom", () => {
  const path = "test/fixtures/a.dat";

  it("reads each PHI field id and passes a declared value", () => {
    const fields = [
      `CA${V.giv}`,
      `CB${V.fam}`,
      `CM${V.street}`,
      `CN${V.city}`,
      `CQ${V.mrn}`,
      `CY${V.mrn}`,
      `C4${V.dob}`,
      `C2${V.mrn}`,
      `C1${V.mrn}`,
      `CC${V.giv2}`,
      `CD${V.fam2}`,
      `DB${V.mrn}`,
      `C1${DECLARED.id}`,
      "AM01",
    ];
    const found = detect(path, `head${RS}${FS}${fields.join(FS)}`);
    expect(places(found)).toEqual(
      ["C1", "C2", "C4", "CA", "CB", "CC", "CD", "CM", "CN", "CQ", "CY", "DB"].sort(),
    );
  });

  it("reads a transmission spelled with escaped separators in a source literal", () => {
    const sep = `${String.fromCharCode(92)}x1c`;
    const source = `\nconst t = "head${sep}CA${V.giv}${sep}CB${V.fam}";\n`;
    const found = detect("test/ncpdp/a.test.ts", source);
    expect(places(found)).toEqual(["CA", "CB"]);
    expect(new Set(found.map((f) => f.line))).toEqual(new Set([2]));
  });
});

// ---------------------------------------------------------------------------
// The floor rules the engine is looser on
// ---------------------------------------------------------------------------

describe("deid-fields: the floor", () => {
  const path = "test/notes.txt";

  it("reports a dashed SSN shape an ID line declares, in either spelling, and leaves the rest", () => {
    const text = `x\nsee ${V.ssnDeclared}\n`;
    for (const decl of [`ID ${V.ssnDeclared}`, `ID ${V.ssnDeclared.replaceAll(HYPHEN, "")}`]) {
      expect(detect(path, text, [decl])).toEqual([{ place: "(ssn)", rule: "ssn", line: 2 }]);
    }
    // An undeclared one is the engine's floor to report.
    expect(detect(path, `see ${V.ssn}\n`)).toEqual([]);
  });

  it("reports an email an EMAIL line declares, in every file or the one it names", () => {
    const text = `write ${V.emailDeclared}\n`;
    expect(detect(path, text, [`EMAIL ${V.emailDeclared}`])).toEqual([
      { place: "(email)", rule: "email", line: 1 },
    ]);
    expect(detect(path, text, [`EMAIL ${path} ${V.emailDeclared}`])).toHaveLength(1);
    // In another file, the engine's floor reports it.
    expect(detect("test/other.txt", text, [`EMAIL ${path} ${V.emailDeclared}`])).toEqual([]);
    // A domain declaration clears it, as it always did.
    expect(detect(path, text, ["EMAILDOMAIN clinic-a.invalid"])).toEqual([]);
  });

  it("runs the whole floor over the literal view of a file the engine does not decode", () => {
    const dash = `${String.fromCharCode(92)}u002d`;
    const spelled = V.ssn.replaceAll(HYPHEN, dash);
    const at = `${String.fromCharCode(92)}x40`;
    const text = `{\n  "a": "${spelled}",\n  "b": "${V.email.replace(AT, at)}"\n}\n`;
    expect(detect("test/fixtures/capture.json", text)).toEqual([
      { place: "(ssn)", rule: "ssn", line: 2 },
      { place: "(email)", rule: "email", line: 3 },
    ]);
  });
});

// ---------------------------------------------------------------------------
// The shape of a finding, and time
// ---------------------------------------------------------------------------

describe("deid-fields: the floor in a source the engine decodes", () => {
  const path = "test/hl7/case.test.ts";
  const BACKSLASH = String.fromCharCode(92);

  it("leaves an escaped SSN or email to the engine, which reports it from its decoded view", () => {
    const ssn = V.ssn.replaceAll(HYPHEN, `${BACKSLASH}x2d`);
    const email = V.email.replace(AT, `${BACKSLASH}x40`);
    expect(detect(path, `const a = "${ssn}";\nconst b = "${email}";\n`)).toEqual([]);
  });

  it("still reports an escaped SSN an ID line declares, or an email an EMAIL line declares", () => {
    const ssn = V.ssnDeclared.replaceAll(HYPHEN, `${BACKSLASH}x2d`);
    const email = V.emailDeclared.replace(AT, `${BACKSLASH}x40`);
    const text = `const a = "${ssn}";\nconst b = "${email}";\n`;
    expect(detect(path, text, [`ID ${V.ssnDeclared}`, `EMAIL ${V.emailDeclared}`])).toEqual([
      { place: "(ssn)", rule: "ssn", line: 1 },
      { place: "(email)", rule: "email", line: 2 },
    ]);
    // An EMAIL line for another file clears nothing here, so the engine reports it.
    expect(
      detect(path, text, [`ID ${V.ssnDeclared}`, `EMAIL other.ts ${V.emailDeclared}`]),
    ).toEqual([{ place: "(ssn)", rule: "ssn", line: 1 }]);
    // A domain declaration clears it everywhere.
    expect(detect(path, text, [`ID ${V.ssnDeclared}`, "EMAILDOMAIN clinic-a.invalid"])).toEqual([
      { place: "(ssn)", rule: "ssn", line: 1 },
    ]);
  });
});

describe("deid-fields: the email shape, read in linear time", () => {
  it("finds exactly what the floor's pattern finds, at the same offsets", () => {
    const pattern = new RegExp(`\\b[A-Za-z0-9._%+-]+${AT}([A-Za-z0-9.-]+\\.[A-Za-z]{2,})\\b`, "g");
    const piece = fc.oneof(
      fc.constantFrom(AT, ".", HYPHEN, "_", "%", "+", "a", "Z", "1", " ", "\n", "co", "x.y", ":"),
      fc.string({ unit: "binary-ascii", maxLength: 4 }),
    );
    checkProperty(
      "email matches equal the floor pattern",
      fc.property(fc.array(piece, { maxLength: 30 }), (pieces) => {
        const text = pieces.join("");
        const byPattern = [...text.matchAll(pattern)].map((m) => [m.index, m[0], m[1]]);
        const found = [...emailMatches(text)].map((m) => [m.index, m.value, m.domain]);
        expect(found).toEqual(byPattern);
      }),
    );
  });
});

describe("deid-fields: what a finding carries", () => {
  it("carries a declared place, a rule and a line, and no other key", () => {
    const detector = deidFieldDetector({ decodeSourceLiterals, isSourceLiteralContainer });
    expect(detector.name).toBe("deid-fields");
    const text = [
      [MSH, PID_DIRTY].join(CR),
      cda(el("given", V.giv)),
      `${isa()}NM1*IL*1*${V.fam}~`,
      `x${FS}CA${V.giv}`,
    ].join("\n");
    const found = detect("test/fixtures/mixed.txt", text, [`ID ${V.ssnDeclared}`]);
    expect(found.length).toBeGreaterThan(5);
    for (const f of found) {
      expect(Object.keys(f).sort()).toEqual(["line", "place", "rule"]);
      expect(detector.places).toContain(f.place);
    }
  });
});

describe("deid-fields: time in proportion to the file, not its square", () => {
  // A finding's line comes from line starts indexed once per view and a binary search, so a
  // large file costs a pass, not a pass per finding. The bound is generous, so a slow runner
  // passes and a reader that counts lines from the start of the file for each match does not.
  const LINES = 40_000;
  const BOUND_MS = 5_000;

  function timed(path: string, text: string): { ms: number; found: PhiFinding[] } {
    const started = performance.now();
    const found = detect(path, text);
    return { ms: performance.now() - started, found };
  }

  it("reads a 40,000-line clean source within the bound", { timeout: 60_000 }, () => {
    const pid = segAt("PID", { 5: `${DECLARED.fam}^${DECLARED.giv}`, 7: DECLARED.dob });
    const line = `export const m = "${asLiteral([MSH, pid].join(CR))}";\n`;
    const { ms, found } = timed("test/big.test.ts", line.repeat(LINES));
    expect(found).toEqual([]);
    expect(ms).toBeLessThan(BOUND_MS);
  });

  it(
    "reads a 40,000-line clean message within the bound, whatever its line ends",
    {
      timeout: 60_000,
    },
    () => {
      const pid = segAt("PID", { 5: `${DECLARED.fam}^${DECLARED.giv}`, 7: DECLARED.dob });
      for (const eol of ["\n", "\r\n", "\r"]) {
        const { ms, found } = timed(
          "test/fixtures/big.hl7",
          [MSH, ...Array.from({ length: LINES }, () => pid)].join(eol),
        );
        expect(found).toEqual([]);
        expect(ms).toBeLessThan(BOUND_MS);
      }
    },
  );

  it("reads 40,000 C-CDA start tags that never close within the bound", { timeout: 60_000 }, () => {
    for (const tag of ["<given ", "<v3:given ", "<birthTime "]) {
      for (const end of ["", ">"]) {
        const text = `<ClinicalDocument xmlns="urn:hl7-org:v3">\n${tag.repeat(LINES)}${end}`;
        const { ms, found } = timed("test/fixtures/open.xml", text);
        expect(found).toEqual([]);
        expect(ms).toBeLessThan(BOUND_MS);
      }
    }
  });

  it("reads one long line of address characters within the bound", { timeout: 60_000 }, () => {
    for (const text of [
      `${"a".concat(HYPHEN).repeat(100_000)}\n`,
      `${`x${AT}${"a.".repeat(50)}`.repeat(2_000)}\n`,
    ]) {
      const { ms, found } = timed("test/fixtures/long.txt", text);
      expect(found).toEqual([]);
      expect(ms).toBeLessThan(BOUND_MS);
    }
  });

  it("reports a finding on each of 40,000 lines within the bound", { timeout: 60_000 }, () => {
    const pid = segAt("PID", { 5: `${V.fam}^${DECLARED.giv}` });
    const { ms, found } = timed(
      "test/fixtures/big.hl7",
      [MSH, ...Array.from({ length: LINES }, () => pid)].join("\r\n"),
    );
    expect(ms).toBeLessThan(BOUND_MS);
    expect(found).toHaveLength(LINES);
    expect(found[LINES - 1]).toEqual({ place: "PID-5.1", rule: "phi-field", line: LINES + 1 });
  });
});

// ---------------------------------------------------------------------------
// Scope
// ---------------------------------------------------------------------------

describe("scope", () => {
  it("walks src, test and scripts, and reads Markdown under them only", () => {
    expect(SCAN_ROOTS).toEqual(["src", "test", "scripts"]);
    expect(isWalkReadable("test/notes.md")).toBe(true);
    expect(isWalkReadable("scripts/README.md")).toBe(true);
    expect(isWalkReadable("docs-content/intro.md")).toBe(false);
    expect(isWalkReadable("README.md")).toBe(false);
    expect(isWalkReadable(".github/workflows/ci.yml")).toBe(true);
  });

  it("reads and refuses on the staged route under the roots only", () => {
    expect(isStagedReadable("test/notes.md")).toBe(true);
    expect(isStagedReadable("src/index.ts")).toBe(true);
    expect(isStagedReadable("test")).toBe(true);
    expect(isStagedReadable("testing/x.ts")).toBe(false);
    expect(isStagedReadable("package.json")).toBe(false);
  });

  it("is run by no shipped command with a bypass, and the override log records none", () => {
    const pkg = readFileSync(join(REPO_ROOT, "package.json"), "utf8");
    expect(pkg).not.toContain("--allow-fixture");
    const log = readFileSync(join(REPO_ROOT, "phi-scan-overrides.md"), "utf8");
    let fenced = false;
    const entries: string[] = [];
    for (const line of log.split(/\r?\n/)) {
      if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
      else if (!fenced && line.startsWith("### ")) entries.push(line);
    }
    expect(entries).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// The scanner as a command, in a scratch repository
// ---------------------------------------------------------------------------

interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

const scratch: string[] = [];

afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true });
});

function git(cwd: string, args: string[]): void {
  const r = spawnSync("git", args, { cwd, encoding: "utf8", shell: false });
  expect(r.status, r.stderr).toBe(0);
}

/**
 * A scratch repository the scanner treats as its root, with the committed allow-list and one
 * tracked file under each root. `realpathSync` because the scanner roots everything at the
 * working directory, which the system reports with links resolved (macOS keeps its temp directory
 * behind `/var`, a link).
 */
function makeRepo(files: Record<string, string> = {}): string {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "deid-phi-scan-")));
  scratch.push(d);
  git(d, ["init", "-q"]);
  const all: Record<string, string> = {
    "scripts/phi-allow-list.txt": readFileSync(ALLOW_LIST, "utf8"),
    "src/index.ts": "export const v = 1;\n",
    "test/smoke.test.ts": "export const smoke = true;\n",
    ...files,
  };
  for (const [rel, content] of Object.entries(all)) {
    mkdirSync(dirname(join(d, rel)), { recursive: true });
    writeFileSync(join(d, rel), content);
  }
  git(d, ["add", "--", ...Object.keys(all)]);
  git(
    d,
    [
      "-c",
      "user.name=scan",
      "-c",
      "user.email=scan@example.com",
      "-c",
      "commit.gpgsign=false",
    ].concat(["commit", "-q", "-m", "seed"]),
  );
  return d;
}

function scanIn(cwd: string, args: string[] = []): RunResult {
  const r = spawnSync(process.execPath, [TSX_CLI, SCANNER, ...args], {
    cwd,
    encoding: "utf8",
    shell: false,
  });
  return { code: r.status ?? -1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

const SPAWN = 60_000;

describe.skipIf(ON_WINDOWS)("the scanner as a command", () => {
  // Skipped on Windows: the cases build symbolic links, which Windows does not make the same way.

  it("reads the committed tree clean", { timeout: SPAWN }, () => {
    const r = scanIn(REPO_ROOT);
    expect(r.stderr).toBe("");
    expect(r.code).toBe(0);
  });

  it(
    "exits 1 for a hit, names the place and the line, and prints no value",
    { timeout: SPAWN },
    () => {
      const repo = makeRepo({ "test/fixtures/a.hl7": `${MSH}\r${PID_DIRTY}\r` });
      const r = scanIn(repo);
      expect(r.code).toBe(1);
      expect(r.stderr).toContain("segment=PID-5.1 line 2 (");
      expect(r.stderr).toContain("detector deid-fields");
      for (const value of [V.fam, V.giv, V.mrn, V.dob]) expect(r.stderr).not.toContain(value);
    },
  );

  it(
    "refuses a symbolic link on a named path, the sweep and the staged route",
    { timeout: SPAWN },
    () => {
      const repo = makeRepo({ "test/fixtures/a.hl7": `${MSH}\r${PID_DIRTY}\r` });
      symlinkSync("a.hl7", join(repo, "test", "fixtures", "link.hl7"));
      for (const spelling of [
        "test/fixtures/link.hl7",
        "./test/fixtures/link.hl7",
        join(repo, "test/fixtures/link.hl7"),
      ]) {
        const named = scanIn(repo, ["--", spelling]);
        expect(named.code).toBe(2);
        expect(named.stderr).not.toContain("segment=");
      }
      expect(scanIn(repo).code).toBe(2);
      git(repo, ["add", "--", "test/fixtures/link.hl7"]);
      expect(scanIn(repo, ["--staged"]).code).toBe(2);
    },
  );

  it("reads Markdown under a root and not outside one", { timeout: SPAWN }, () => {
    const message = `${MSH}\r${PID_DIRTY}\r`;
    expect(scanIn(makeRepo({ "docs/a.md": message })).code).toBe(0);
    const repo = makeRepo({ "test/a.md": message });
    const r = scanIn(repo);
    expect(r.code).toBe(1);
    expect(r.stderr).toContain("HIT: test/a.md");
  });

  it(
    "refuses at 2, never 1, when the allow-list is missing or a root yields nothing",
    { timeout: SPAWN },
    () => {
      const repo = makeRepo();
      unlinkSync(join(repo, "scripts", "phi-allow-list.txt"));
      expect(scanIn(repo).code).toBe(2);
      const starved = makeRepo();
      git(starved, ["rm", "-q", "src/index.ts"]);
      expect(scanIn(starved).code).toBe(2);
    },
  );
});

describe("phi-scan: a start that names no script file still scans", { timeout: 60_000 }, () => {
  // The script asks `process.argv[1]` whether it is the command. In each start below that names no
  // file, so the answer has to be yes: a no exits 0 with nothing scanned, which reads as clean.
  const startRoots: string[] = [];

  afterAll(() => {
    for (const root of startRoots) rmSync(root, { recursive: true, force: true });
  });

  /** Start tsx with `args` in a repository that holds this scanner, its engine and one violator. */
  function startOverViolator(
    args: readonly string[],
    input = "",
  ): { code: number | null; stdout: string; stderr: string } {
    const root = mkdtempSync(join(realpathSync(tmpdir()), "phi-scan-start-"));
    startRoots.push(root);
    // A folder with the script's name, which `scripts/phi-scan` then names in place of the script.
    for (const folder of ["scripts/phi-scan", "src", "test/fixtures", "docs-content"]) {
      mkdirSync(join(root, folder), { recursive: true });
    }
    for (const name of ["package.json", "scripts/phi-scan.ts", "scripts/phi-allow-list.txt"]) {
      copyFileSync(join(process.cwd(), name), join(root, name));
    }
    symlinkSync(join(process.cwd(), "node_modules"), join(root, "node_modules"), "junction");
    const files = {
      ".gitignore": "node_modules\n",
      "README.md": "# Placeholder\n",
      "docs-content/page.md": "# Placeholder\n",
      "src/ordinary.ts": "export const answer = 42;\n",
      "test/fixtures/ordinary.txt": "placeholder\n",
      "test/importer.ts": 'import "../scripts/phi-scan.ts";\n',
      "test/violator.ts": `export const id = "${["123", "45", "6789"].join("-")}";\n`,
    };
    for (const [name, text] of Object.entries(files)) writeFileSync(join(root, name), text);
    const identity = ["-c", "user.name=t", "-c", "user.email=t@example.com"];
    for (const step of [
      ["init", "-q"],
      ["add", "."],
      [...identity, "-c", "commit.gpgsign=false", "commit", "-qm", "base"],
    ]) {
      const done = spawnSync("git", step, { cwd: root, encoding: "utf8" });
      expect(done.status, done.stderr).toBe(0);
    }
    const tsx = join(process.cwd(), "node_modules", "tsx", "dist", "cli.mjs");
    const run = spawnSync(process.execPath, [tsx, ...args], {
      cwd: root,
      encoding: "utf8",
      input,
      timeout: 30_000,
    });
    return { code: run.status, stdout: run.stdout, stderr: run.stderr };
  }

  function expectReport(run: { code: number | null; stdout: string; stderr: string }): void {
    expect(run.code, `${run.stdout}${run.stderr}`).toBe(1);
    expect(run.stderr).toContain("HIT: test/violator.ts");
  }

  // Skipped on Deno, which will not start a folder's name.
  it.skipIf("Deno" in globalThis)(
    "by its name without the extension, beside a folder of that name",
    () => {
      expectReport(startOverViolator(["scripts/phi-scan"]));
    },
  );

  // Skipped on Bun and Deno, where tsx given no argument never reads its standard input.
  it.skipIf("Deno" in globalThis || process.versions["bun"] !== undefined)(
    "from standard input, with no argument",
    () => {
      const source = readFileSync(join(process.cwd(), "scripts", "phi-scan.ts"), "utf8");
      expectReport(startOverViolator([], source));
    },
  );

  // Skipped on Deno, which does not load the module: it ignores `--import` beside `-e`, and it has no
  // `import()` in the inline script it runs for tsx.
  it.skipIf("Deno" in globalThis)("by --import, ahead of an inline script", () => {
    expectReport(startOverViolator(["--import", "./scripts/phi-scan.ts", "-e", "0"]));
  });

  it.skipIf("Deno" in globalThis)("by an import() in an inline script", () => {
    expectReport(startOverViolator(["-e", 'import("./scripts/phi-scan.ts")']));
  });

  it("but scans nothing when another script file imports it", () => {
    const run = startOverViolator(["test/importer.ts"]);
    expect(run.code, run.stderr).toBe(0);
    // Node may warn here about tsx itself, so only the scanner's own output is looked for.
    expect(run.stdout + run.stderr).not.toContain("[phi-scan]");
  });
});
