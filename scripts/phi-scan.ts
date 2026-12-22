#!/usr/bin/env tsx
/**
 * `@cosyte/deid` PHI scanner: the CI and pre-commit half of the PHI commit gate.
 *
 * THE MACHINERY IS NOT IN THIS FILE. Argument parsing and the three modes (`--staged`, named
 * paths, and the sweep), the allow-list and override-log readers, the walk and its union with the
 * bytes git carries at every index path, the completeness rule, every refusal (a symbolic link, a
 * FIFO, a gitlink, an unmerged entry, a starved root, an `--allow-fixture`), the report, and the
 * cross-cutting floor (a dashed SSN shape, an email at an undeclared domain) live in
 * `@cosyte/script-utils/phi-scan`. What is here is what is this repository's own: the scope, and
 * one plug-in, `deid-fields`, that carries the field detectors for the four formats whose text
 * this repository's tests embed.
 *
 * A FINDING CARRIES A PLACE AND A RULE, NEVER A VALUE. The plug-in returns `{ place, rule, line }`,
 * where `place` is one of the locators it declares below before any file is read (`PID-5.1`,
 * `NM1-03`, `<given>`, `CA`, `(ssn)`) and `rule` is one of the engine's rule names. The engine
 * prints its own sentence for the rule. A matched value is held only inside `detect`, to compare
 * two views of one file, and never leaves it.
 *
 * WHAT THE PLUG-IN READS. Every rule below is the rule this repository's scanner held before it
 * moved to the engine, kept as it was:
 *
 * - HL7 v2: the listed components of the PID, NK1, GT1, IN1 and IN2 PHI fields. A message header
 *   (`MSH` with its separator and two to eight encoding characters, then the separator again) is
 *   found anywhere on a line and gives the delimiters; without one the default delimiters are used.
 * - C-CDA: the direct text of the header person-name and address elements and `birthTime@value`,
 *   in a document carrying the `urn:hl7-org:v3` namespace, before its `structuredBody` or
 *   `nonXMLBody`. A body `<name>` can be a drug, so the body is not read.
 * - X12: the patient-entity `NM1` and `N1` name and id, `SBR-03` and `SBR-04`, `DMG-02`, and a
 *   PHI-qualified `REF-02`, in an interchange whose 106-character `ISA` header passes its fixed
 *   widths. A segment is read line by line and again with its line breaks removed.
 * - NCPDP Telecom: each PHI field id, in text split on the field, group and segment separators.
 *
 * Each value is compared, upper-cased, with every `NAME`, `ID` and `DOB` line together. `ADDR`,
 * `ADDRESS`, `CITY`, `ZIP` and `PHONE` lines clear nothing here, because they never did. A value
 * that is a whole `${identifier.path}` substitution site is a hole in a template, not a value, and
 * is skipped.
 *
 * THREE VIEWS OF EVERY FILE. The detectors read the raw text, and then the file's string literals
 * with `\r`, `\n`, `\t`, `\xHH` and `\uHHHH` decoded, joined by CR LF, in addition and never
 * instead: a test module here spells a message inside one quoted literal, so its bytes hold a
 * backslash and an `r` where the message holds a CR. The literal view adds only what the raw view
 * did not find. Then the same literals once more with every escape read as JavaScript reads it, as
 * the engine decodes a source (`\u{7c}` for a separator, `\-` for a dash), which adds only a value
 * at a place and line the first two did not report. The engine also hands a JavaScript or
 * TypeScript source back with its own decoding of the whole file; the plug-in reads nothing from
 * it, since a decoded quote there lets a value run on into the code after its literal, and the
 * third view reads the same escapes inside each literal.
 *
 * TWO FLOOR RULES THE ENGINE IS LOOSER ON, KEPT. The engine clears a dashed SSN shape that an `ID`
 * line declares, and an email that an `EMAIL` line declares. This repository's scanner did
 * neither, so the plug-in reports exactly those, and the engine reports every other floor finding
 * itself. The plug-in also runs the floor over its literal view, which the engine does not build,
 * and reports from it what the engine does not: a value the engine's floor reports from the raw
 * text or its own decoded view of a source is not reported a second time.
 *
 * SCOPE. The sweep walks `src/`, `test/` and `scripts/`, and the engine adds the bytes git carries
 * at every tracked path. Markdown is read under those three roots and nowhere else: a document
 * elsewhere may describe a violator value, and under a root a Markdown name is no evidence about
 * what a file or a link holds. The staged route reads what is staged under the three roots.
 *
 * Exit codes: 0 clean, 1 hits found, 2 the scan could not be performed or refused.
 */

import { realpathSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type {
  AllowList,
  PhiDetector,
  PhiDetectorInput,
  PhiFinding,
  PhiRule,
} from "@cosyte/script-utils/phi-scan";

// ---------------------------------------------------------------------------
// Scope
// ---------------------------------------------------------------------------

/**
 * The roots the sweep walks. This repository keeps its document text inline in `.ts` test modules,
 * so `test/` is walked whole; `src/` for its doc comment examples; `scripts/` for the tools and the
 * allow-list itself. The engine refuses a sweep in which one of them yields no file.
 */
export const SCAN_ROOTS: readonly string[] = ["src", "test", "scripts"];

function isUnderScanRoot(relPath: string): boolean {
  return SCAN_ROOTS.some((r) => relPath === r || relPath.startsWith(`${r}/`));
}

/** The sweeping routes read every file but Markdown outside the scan roots. */
export function isWalkReadable(relPath: string): boolean {
  return isUnderScanRoot(relPath) || !relPath.toLowerCase().endsWith(".md");
}

/** The staged route reads, and refuses a link or other non-file among, what is under a root. */
export function isStagedReadable(relPath: string): boolean {
  return isUnderScanRoot(relPath);
}

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

/**
 * The one-based line of an offset, from line starts indexed once per text and found by binary
 * search. A line ends at CR LF, a lone CR or a lone LF, each counted once.
 */
export function lineIndex(text: string): (offset: number) => number {
  const starts = [0];
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    if (c === 13) {
      if (text.charCodeAt(i + 1) === 10) i += 1;
      starts.push(i + 1);
    } else if (c === 10) {
      starts.push(i + 1);
    }
  }
  return (offset) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((starts[mid] ?? 0) <= offset) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

/** A text a detector reads, and where each of its characters sits in the file. */
interface View {
  text: string;
  /** The file offset of the character at `offset` in `text`. */
  at: (offset: number) => number;
  literal: boolean;
}

/** The JavaScript string escapes a source uses to embed wire text, and only those. */
const SOURCE_ESCAPE = /\\(r|n|t|x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4})/g;

/** A string or template literal: the usual approximation, ending at its first unescaped quote. */
const SOURCE_LITERAL = /"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g;

function decodeEscape(seq: string): string {
  if (seq === "r") return "\r";
  if (seq === "n") return "\n";
  if (seq === "t") return "\t";
  return String.fromCharCode(parseInt(seq.slice(1), 16));
}

/** Appends one literal's decoded text to `out`, and the file offset of each character to `offsets`. */
type LiteralDecoder = (raw: string, base: number, out: string[], offsets: number[]) => void;

/**
 * The escapes this scanner's rules were written against: `\r`, `\n`, `\t`, `\xHH` and `\uHHHH`,
 * each found wherever a backslash stands before one, a doubled backslash included.
 */
const decodeWireEscapes: LiteralDecoder = (raw, base, out, offsets) => {
  let last = 0;
  for (const e of raw.matchAll(SOURCE_ESCAPE)) {
    for (let i = last; i < e.index; i += 1) offsets.push(base + i);
    out.push(raw.slice(last, e.index), decodeEscape(e[1] ?? ""));
    offsets.push(base + e.index);
    last = e.index + e[0].length;
  }
  for (let i = last; i < raw.length; i += 1) offsets.push(base + i);
  out.push(raw.slice(last));
};

/** The single-character escapes JavaScript decodes to another character. */
const SIMPLE_ESCAPES: Readonly<Record<string, string>> = {
  n: "\n",
  r: "\r",
  t: "\t",
  b: "\b",
  f: "\f",
  v: "\v",
  0: "\0",
};

const HEX4 = /^[0-9a-fA-F]{4}$/;
const HEX2 = /^[0-9a-fA-F]{2}$/;
const HEX_CODE_POINT = /^[0-9a-fA-F]{1,6}$/;

/**
 * Every escape as JavaScript reads it, the way the scan engine decodes a source: a doubled
 * backslash is one backslash and is never read again, `\u{H...}` is a code point, `\uHHHH` and
 * `\xHH` a code unit, the single-character escapes their character, and any other escaped
 * character (`\-`, `\|`) itself.
 */
const decodeJavaScriptEscapes: LiteralDecoder = (raw, base, out, offsets) => {
  let i = 0;
  while (i < raw.length) {
    const slash = raw.indexOf("\\", i);
    const plainEnd = slash < 0 ? raw.length : slash;
    for (let j = i; j < plainEnd; j += 1) offsets.push(base + j);
    out.push(raw.slice(i, plainEnd));
    if (slash < 0) return;
    // A backslash at the very end stays one: it escapes nothing.
    const next = slash + 1 < raw.length ? raw.charAt(slash + 1) : "\\";
    let decoded: string = SIMPLE_ESCAPES[next] ?? next;
    let width = slash + 1 < raw.length ? 2 : 1;
    // The first `}` within reach of six digits; a farther one cannot close a valid code point.
    const near =
      next === "u" && raw.charAt(slash + 2) === "{" ? raw.slice(slash + 3, slash + 10) : "";
    const close = near.indexOf("}");
    const body = close < 0 ? "" : near.slice(0, close);
    const cp = HEX_CODE_POINT.test(body) ? parseInt(body, 16) : -1;
    if (cp >= 0 && cp <= 0x10ffff) {
      decoded = String.fromCodePoint(cp);
      width = close + 4;
    } else if (next === "u" && HEX4.test(raw.slice(slash + 2, slash + 6))) {
      decoded = String.fromCharCode(parseInt(raw.slice(slash + 2, slash + 6), 16));
      width = 6;
    } else if (next === "x" && HEX2.test(raw.slice(slash + 2, slash + 4))) {
      decoded = String.fromCharCode(parseInt(raw.slice(slash + 2, slash + 4), 16));
      width = 4;
    }
    for (let k = 0; k < decoded.length; k += 1) offsets.push(base + slash);
    out.push(decoded);
    i = slash + width;
  }
};

/** One literal's text with every escape read as JavaScript reads it. */
export function decodeLiteral(raw: string): string {
  const out: string[] = [];
  decodeJavaScriptEscapes(raw, 0, out, []);
  return out.join("");
}

/**
 * Every non-empty string and template literal in a text, decoded by `decode`, joined by CR LF,
 * with the file offset of each character. A separator maps to the end of the literal before it.
 */
function literalView(text: string, decode: LiteralDecoder): View | undefined {
  const out: string[] = [];
  const offsets: number[] = [];
  for (const m of text.matchAll(SOURCE_LITERAL)) {
    const raw = m[1] ?? m[2] ?? m[3];
    if (raw === undefined || raw.length === 0) continue;
    const base = m.index + 1;
    if (offsets.length > 0) {
      out.push("\r\n");
      const prev = offsets[offsets.length - 1] ?? base;
      offsets.push(prev, prev);
    }
    decode(raw, base, out, offsets);
  }
  const joined = out.join("");
  if (joined.length === 0 || joined === text) return undefined;
  return { text: joined, at: (o) => offsets[o] ?? offsets[offsets.length - 1] ?? 0, literal: true };
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/** What a field detector raises: a place, a rule, an offset in its view, and the value. */
type Emit = (place: string, rule: PhiRule, offset: number, value: string) => void;

/** A whole `${identifier.path}` substitution site: a hole in a template, not a value. */
const SUBSTITUTION_SITE = /^\$\{[A-Za-z_$][A-Za-z0-9_$]*(?:\.[A-Za-z_$][A-Za-z0-9_$]*)*\}$/;

/** Every `NAME`, `ID` and `DOB` declaration, upper-cased, as one set. */
function syntheticTokens(allow: AllowList): Set<string> {
  const set = new Set<string>();
  for (const n of allow.names) set.add(n);
  for (const i of allow.ids) set.add(i);
  for (const d of allow.dobs) set.add(d.toUpperCase());
  return set;
}

/** Each non-empty line of a text and its offset. */
function* nonEmptyLines(text: string): Generator<{ line: string; at: number }> {
  for (const m of text.matchAll(/[^\r\n]+/g)) yield { line: m[0], at: m.index };
}

// ---------------------------------------------------------------------------
// HL7 v2
// ---------------------------------------------------------------------------

/**
 * The PHI-bearing fields of the patient, relative, guarantor and insured segments, with the
 * components that carry a name, date of birth, SSN, record number, phone, street or city. Mirrors
 * `src/hl7/locus-map.ts`. State, ZIP and type-code components are left out on purpose.
 */
const HL7_PHI_FIELDS: Readonly<Record<string, ReadonlyArray<{ field: number; comps: number[] }>>> =
  {
    PID: [
      { field: 2, comps: [1] },
      { field: 3, comps: [1] },
      { field: 4, comps: [1] },
      { field: 5, comps: [1, 2, 3] },
      { field: 6, comps: [1, 2] },
      { field: 7, comps: [1] },
      { field: 9, comps: [1, 2] },
      { field: 11, comps: [1, 3] },
      { field: 12, comps: [1] },
      { field: 13, comps: [1, 4] },
      { field: 14, comps: [1] },
      { field: 18, comps: [1] },
      { field: 19, comps: [1] },
      { field: 20, comps: [1] },
      { field: 21, comps: [1] },
      { field: 23, comps: [1] },
      { field: 29, comps: [1] },
    ],
    NK1: [
      { field: 2, comps: [1, 2] },
      { field: 4, comps: [1, 3] },
      { field: 5, comps: [1] },
      { field: 6, comps: [1] },
      { field: 30, comps: [1, 2] },
      { field: 31, comps: [1] },
      { field: 32, comps: [1, 3] },
      { field: 33, comps: [1] },
      { field: 37, comps: [1] },
    ],
    GT1: [
      { field: 2, comps: [1] },
      { field: 3, comps: [1, 2] },
      { field: 4, comps: [1, 2] },
      { field: 5, comps: [1, 3] },
      { field: 6, comps: [1] },
      { field: 7, comps: [1] },
      { field: 8, comps: [1] },
      { field: 12, comps: [1] },
      { field: 19, comps: [1] },
    ],
    IN1: [
      { field: 8, comps: [1] },
      { field: 16, comps: [1, 2] },
      { field: 18, comps: [1] },
      { field: 19, comps: [1, 3] },
      { field: 36, comps: [1] },
      { field: 49, comps: [1] },
    ],
    IN2: [
      { field: 2, comps: [1] },
      { field: 3, comps: [1, 2] },
      { field: 6, comps: [1] },
      { field: 7, comps: [1] },
      { field: 8, comps: [1, 2] },
      { field: 61, comps: [1] },
      { field: 63, comps: [1] },
    ],
  };

const HL7_PLACES: readonly string[] = Object.entries(HL7_PHI_FIELDS).flatMap(([seg, specs]) =>
  specs.flatMap(({ field, comps }) => comps.map((c) => `${seg}-${String(field)}.${String(c)}`)),
);

/** A whole MSH-1 and MSH-2: a separator, two to eight encoding characters, the separator again. */
const MSH_HEADER = /(?:^|[^A-Za-z0-9])MSH([^A-Za-z0-9\s])[^A-Za-z0-9\s]{2,8}\1/;

function scanHl7(view: View, allowed: ReadonlySet<string>, emit: Emit): void {
  const lines = [...nonEmptyLines(view.text)];
  let msh: string | undefined;
  let mshAt = -1;
  for (const { line } of lines) {
    const m = MSH_HEADER.exec(line);
    if (m !== null) {
      msh = line;
      mshAt = line.indexOf(`MSH${m[1] ?? "|"}`, m.index);
      break;
    }
  }
  const encRaw =
    msh === undefined ? "" : (msh.slice(mshAt + 4).split(msh.charAt(mshAt + 3))[0] ?? "");
  // A source literal spells HL7's own backslash doubled.
  const enc = encRaw.replace(/\\\\/g, "\\") || "^~\\&";
  const fieldSep = (msh === undefined ? "" : msh.charAt(mshAt + 3)) || "|";
  const compSep = enc.charAt(0) || "^";
  const repSep = enc.charAt(1) || "~";
  const subSep = enc.charAt(3) || "&";

  for (const { line: lineRaw, at } of lines) {
    // Indentation is stripped in the literal view only: in the raw view the closing quote of a
    // template literal would otherwise ride along on the last field.
    const line = view.literal ? lineRaw.replace(/^[ \t]+/, "") : lineRaw;
    const name = line.slice(0, 3);
    const spec = HL7_PHI_FIELDS[name];
    if (spec === undefined) continue;
    if (line.charAt(3) !== fieldSep) continue;
    const fields = line.split(fieldSep);
    for (const { field, comps } of spec) {
      const raw = fields[field];
      if (raw === undefined || raw.length === 0) continue;
      for (const rep of raw.split(repSep)) {
        const components = rep.split(compSep);
        for (const c of comps) {
          const value = (components[c - 1] ?? "").split(subSep)[0] ?? "";
          if (value.length === 0 || SUBSTITUTION_SITE.test(value)) continue;
          if (!allowed.has(value.toUpperCase())) {
            emit(`${name}-${String(field)}.${String(c)}`, "phi-field", at, value);
          }
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// C-CDA
// ---------------------------------------------------------------------------

/** Header person-name and address elements whose direct text must be declared. */
const CCDA_ELEMENTS: ReadonlyArray<readonly [string, PhiRule]> = [
  ["given", "name"],
  ["family", "name"],
  ["prefix", "name"],
  ["suffix", "name"],
  ["name", "name"],
  ["streetAddressLine", "address"],
  ["city", "address"],
  ["county", "address"],
];

/**
 * For each element, the start of its tag (`<given`, `<v3:given`) and its closing tag, read at one
 * place. The text between is found with {@link NextIndex}, so the scan stays linear in the header.
 */
const CCDA_ELEMENT_RES: ReadonlyArray<readonly [string, PhiRule, RegExp, RegExp]> =
  CCDA_ELEMENTS.map(
    ([el, rule]) =>
      [
        el,
        rule,
        new RegExp(`<(?:\\w+:)?${el}\\b`, "g"),
        new RegExp(`</(?:\\w+:)?${el}>`, "y"),
      ] as const,
  );

/** The start of a `birthTime` tag. */
const BIRTH_TIME_OPEN = /<(?:\w+:)?birthTime\b/g;

/** Every `value="` that starts a word, the only one the `birthTime` rule reads. */
const VALUE_ATTRIBUTE = /\bvalue="/g;

/**
 * Where a character next occurs at or after each offset of a text, built once per text: `-1` when it
 * does not occur again. One pass, so every lookup after it is constant time.
 */
type NextIndex = Int32Array;

function nextIndex(text: string, ch: string): NextIndex {
  const table = new Int32Array(text.length + 1);
  let next = -1;
  table[text.length] = next;
  for (let i = text.length - 1; i >= 0; i -= 1) {
    if (text.charAt(i) === ch) next = i;
    table[i] = next;
  }
  return table;
}

/**
 * Each header element's direct text, as `<el ...>text</el>` reads it with a prefix allowed on
 * either tag: the first `>` after the tag name ends the start tag, the text runs to the next `<`,
 * and the closing tag must start there. Matches do not overlap, and a start that fails is followed
 * by a search from the next character, so this finds what the single pattern
 * `<(?:\w+:)?el\b[^>]*>([^<]*)</(?:\w+:)?el>` finds with `matchAll`, in time linear in the header
 * however many start tags are never closed.
 */
function* elementTexts(
  header: string,
  open: RegExp,
  close: RegExp,
  gt: NextIndex,
  lt: NextIndex,
): Generator<{ text: string; at: number }> {
  open.lastIndex = 0;
  for (let m = open.exec(header); m !== null; m = open.exec(header)) {
    const end = gt[m.index + m[0].length] ?? -1;
    const textEnd = end < 0 ? -1 : (lt[end + 1] ?? -1);
    close.lastIndex = textEnd;
    if (textEnd >= 0 && close.test(header)) {
      yield { text: header.slice(end + 1, textEnd), at: m.index };
      open.lastIndex = close.lastIndex;
    } else {
      open.lastIndex = m.index + 1;
    }
  }
}

/**
 * Each `birthTime` tag's `value` attribute: the last word-initial `value` with an opening quote
 * before the tag's first `>`, whose value runs to the next quote, or failing that the one before it.
 * Matches do not overlap, so this finds what the single pattern
 * `<(?:\w+:)?birthTime\b[^>]*\bvalue="([^"]*)"` finds with `matchAll`, in linear time.
 */
function* birthTimeValues(
  header: string,
  gt: NextIndex,
  quote: NextIndex,
): Generator<{ text: string; at: number }> {
  const values = [...header.matchAll(VALUE_ATTRIBUTE)].map((v) => v.index);
  BIRTH_TIME_OPEN.lastIndex = 0;
  for (let m = BIRTH_TIME_OPEN.exec(header); m !== null; m = BIRTH_TIME_OPEN.exec(header)) {
    const from = m.index + m[0].length;
    const tagEnd = gt[from] ?? -1;
    const limit = tagEnd < 0 ? header.length : tagEnd;
    // The last `value="` that starts in the tag, then the one before it.
    let i = lastBelow(values, limit);
    let found: { text: string; at: number; end: number } | undefined;
    for (let tries = 0; tries < 2 && i >= 0 && (values[i] ?? -1) >= from; tries += 1, i -= 1) {
      const valueAt = (values[i] ?? 0) + 7;
      const valueEnd = quote[valueAt] ?? -1;
      if (valueEnd >= 0) {
        found = { text: header.slice(valueAt, valueEnd), at: m.index, end: valueEnd + 1 };
        break;
      }
    }
    if (found === undefined) {
      BIRTH_TIME_OPEN.lastIndex = m.index + 1;
      continue;
    }
    yield { text: found.text, at: found.at };
    BIRTH_TIME_OPEN.lastIndex = found.end;
  }
}

/** The index in an ascending list of the last entry below `limit`, or `-1` when there is none. */
function lastBelow(sorted: readonly number[], limit: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((sorted[mid] ?? limit) < limit) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

const CCDA_PLACES: readonly string[] = [
  ...CCDA_ELEMENTS.map(([el]) => `<${el}>`),
  "birthTime@value",
];

/**
 * Every value the C-CDA rules read in a document header, in the order they are checked: each
 * element's direct text, then each `birthTime` value, with the place, the rule and the offset of
 * the tag.
 */
export function ccdaHeaderValues(
  header: string,
): { text: string; place: string; rule: PhiRule; at: number }[] {
  const out: { text: string; place: string; rule: PhiRule; at: number }[] = [];
  const gt = nextIndex(header, ">");
  const lt = nextIndex(header, "<");
  for (const [el, rule, open, close] of CCDA_ELEMENT_RES) {
    for (const m of elementTexts(header, open, close, gt, lt)) {
      out.push({ text: m.text, place: `<${el}>`, rule, at: m.at });
    }
  }
  for (const m of birthTimeValues(header, gt, nextIndex(header, '"'))) {
    out.push({ text: m.text, place: "birthTime@value", rule: "birth-date", at: m.at });
  }
  return out;
}

function scanCcda(view: View, allowed: ReadonlySet<string>, emit: Emit): void {
  const content = view.text;
  if (!content.includes("urn:hl7-org:v3")) return;
  const bodyAt = content.search(/<(?:\w+:)?structuredBody[\s>]/);
  const nonXmlAt = content.search(/<(?:\w+:)?nonXMLBody[\s>]/);
  let end = content.length;
  if (bodyAt >= 0) end = Math.min(end, bodyAt);
  if (nonXmlAt >= 0) end = Math.min(end, nonXmlAt);
  const header = content.slice(0, end);

  const check = (value: string, place: string, rule: PhiRule, at: number): void => {
    const v = value.trim();
    if (v.length === 0 || SUBSTITUTION_SITE.test(v)) return;
    if (!allowed.has(v.toUpperCase())) emit(place, rule, at, v);
  };
  for (const m of ccdaHeaderValues(header)) check(m.text, m.place, m.rule, m.at);
}

// ---------------------------------------------------------------------------
// X12
// ---------------------------------------------------------------------------

/** NM1-01 and N1-01 entity codes whose name and id are the covered individual's. */
const X12_PATIENT_ENTITY_CODES = new Set<string>(["IL", "QC", "03", "QD", "GD", "74", "S1", "S3"]);
/** REF-01 qualifiers whose REF-02 is a patient identifier. */
const X12_REF_PHI_QUALIFIERS = new Set<string>([
  "SY",
  "1W",
  "0F",
  "1L",
  "IG",
  "EA",
  "23",
  "6P",
  "1H",
]);

const X12_PLACES: readonly string[] = [
  "NM1-03",
  "NM1-04",
  "NM1-09",
  "N1-02",
  "N1-04",
  "SBR-03",
  "SBR-04",
  "DMG-02",
  "REF-02",
];

/** The first 106 characters from `at` with line breaks removed, or fewer at the end of the text. */
function isaWindow(src: string, at: number): string {
  let out = "";
  for (let i = at; i < src.length && out.length < 106; i += 1) {
    const ch = src.charAt(i);
    if (ch !== "\r" && ch !== "\n") out += ch;
  }
  return out;
}

function scanX12(view: View, allowed: ReadonlySet<string>, emit: Emit): void {
  const content = view.text;
  const src = content.trimStart();
  const lead = content.length - src.length;
  let header = "";
  let bodyAt = -1;
  for (const m of src.matchAll(/(?:^|[^A-Za-z0-9])ISA[^A-Za-z0-9\s]/g)) {
    const at = m.index + m[0].length - 4;
    const candidate = isaWindow(src, at);
    if (candidate.length < 106) continue;
    if (candidate.charAt(6) !== candidate.charAt(3)) continue; // ISA01 is two wide
    if (/[A-Za-z0-9\s]/.test(candidate.charAt(105))) continue;
    header = candidate;
    bodyAt = at;
    break;
  }
  if (header.length === 0) return;
  const elementSep = header.charAt(3);
  const segTerm = header.charAt(105);
  if (elementSep.length === 0 || segTerm.length === 0) return;

  // One value is reported once per place: each piece is offered line by line and again with its
  // line breaks removed.
  const seen = new Set<string>();
  const check = (value: string, place: string, at: number): void => {
    const v = value.trim();
    if (v.length === 0 || SUBSTITUTION_SITE.test(v)) return;
    const key = `${place} ${v.toUpperCase()}`;
    if (seen.has(key)) return;
    if (!allowed.has(v.toUpperCase())) {
      seen.add(key);
      emit(place, "phi-field", at, v);
    }
  };

  let from = lead + bodyAt;
  while (from <= content.length) {
    const next = content.indexOf(segTerm, from);
    const end = next < 0 ? content.length : next;
    const piece = content.slice(from, end);
    for (const m of piece.matchAll(/[^\r\n]+/g)) {
      scanX12Segment(m[0], elementSep, from + m.index, check);
    }
    const rejoined = piece.replace(/[\r\n]/g, "");
    if (rejoined !== piece) scanX12Segment(rejoined, elementSep, from, check);
    if (next < 0) break;
    from = next + segTerm.length;
  }
}

function scanX12Segment(
  seg: string,
  elementSep: string,
  at: number,
  check: (value: string, place: string, at: number) => void,
): void {
  const els = seg.split(elementSep);
  const id = els[0];
  if (id === "NM1") {
    // A provider or organization entity's name is retained by the de-identifier, so not read.
    if (!X12_PATIENT_ENTITY_CODES.has((els[1] ?? "").toUpperCase())) return;
    check(els[3] ?? "", "NM1-03", at);
    check(els[4] ?? "", "NM1-04", at);
    check(els[9] ?? "", "NM1-09", at);
  } else if (id === "N1") {
    if (!X12_PATIENT_ENTITY_CODES.has((els[1] ?? "").toUpperCase())) return;
    check(els[2] ?? "", "N1-02", at);
    check(els[4] ?? "", "N1-04", at);
  } else if (id === "SBR") {
    check(els[3] ?? "", "SBR-03", at);
    check(els[4] ?? "", "SBR-04", at);
  } else if (id === "DMG") {
    check(els[2] ?? "", "DMG-02", at);
  } else if (id === "REF") {
    if (X12_REF_PHI_QUALIFIERS.has((els[1] ?? "").toUpperCase())) check(els[2] ?? "", "REF-02", at);
  }
}

// ---------------------------------------------------------------------------
// NCPDP Telecom
// ---------------------------------------------------------------------------

/** Field ids carrying patient, cardholder or prescriber PHI. Ids are unique across segments. */
const TELECOM_PHI_FIELD_IDS: readonly string[] = [
  "CA", // patient first name
  "CB", // patient last name
  "CM", // patient street address
  "CN", // patient city
  "CQ", // patient phone
  "CY", // patient id
  "C4", // date of birth
  "C2", // cardholder id
  "C1", // group id
  "CC", // cardholder first name
  "CD", // cardholder last name
  "DB", // prescriber id
];
const TELECOM_IDS = new Set(TELECOM_PHI_FIELD_IDS);

function scanTelecom(view: View, allowed: ReadonlySet<string>, emit: Emit): void {
  const content = view.text;
  let from = 0;
  for (const m of content.matchAll(/[\x1c\x1d\x1e]|$/g)) {
    const token = content.slice(from, m.index);
    const at = from;
    from = m.index + m[0].length;
    if (token.length < 2) continue;
    const id = token.slice(0, 2).toUpperCase();
    if (!TELECOM_IDS.has(id)) continue;
    const value = token.slice(2).trim();
    if (value.length === 0 || SUBSTITUTION_SITE.test(value)) continue;
    if (!allowed.has(value.toUpperCase())) emit(id, "phi-field", at, value);
  }
}

// ---------------------------------------------------------------------------
// Floor rules the engine is looser on
// ---------------------------------------------------------------------------

const DASHED_SSN = /\b\d{3}-\d{2}-\d{4}\b/g;

/** The characters of an address's local part, of its domain, and of a word, as the floor reads them. */
const LOCAL_CHAR = /[A-Za-z0-9._%+-]/;
const DOMAIN_CHAR = /[A-Za-z0-9.-]/;
const LETTER = /[A-Za-z]/;
const WORD_CHAR = /\w/;

/**
 * Every email shape in a text: what `matchAll` finds with the floor's pattern
 * `\b[A-Za-z0-9._%+-]+@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b`, the same matches at the same offsets, in
 * time linear in the text. The pattern tries each start in a long run of local-part characters
 * and reads to the run's end from each, which is quadratic on a line with no `@`; this reads from
 * each `@` instead. The local part is the run of local-part characters before the `@`, starting at
 * its first word boundary at or after the end of the last match. The domain is the longest run of
 * domain characters after the `@` that ends in a dot, two or more letters and a word boundary.
 */
export function* emailMatches(
  text: string,
): Generator<{ index: number; value: string; domain: string }> {
  let lastEnd = 0;
  for (let at = text.indexOf("@"); at >= 0; at = text.indexOf("@", at + 1)) {
    if (at < lastEnd) continue;
    let start = at;
    while (start > lastEnd && LOCAL_CHAR.test(text.charAt(start - 1))) start -= 1;
    let index = -1;
    for (let p = start; p < at; p += 1) {
      if (wordAt(text, p - 1) !== wordAt(text, p)) {
        index = p;
        break;
      }
    }
    if (index < 0) continue;
    const end = domainEnd(text, at + 1);
    if (end < 0) continue;
    yield { index, value: text.slice(index, end), domain: text.slice(at + 1, end) };
    lastEnd = end;
  }
}

/** Whether the character at `i` is a word character; outside the text it is not. */
function wordAt(text: string, i: number): boolean {
  return i >= 0 && i < text.length && WORD_CHAR.test(text.charAt(i));
}

/**
 * Where the domain that starts at `from` ends, or `-1`: the end of the longest run of domain
 * characters there that is at least one character, a dot, two or more letters, and then no word
 * character. A letter run can only end at a word boundary where it ends, so each dot is tried once,
 * from the right.
 */
function domainEnd(text: string, from: number): number {
  let end = from;
  while (end < text.length && DOMAIN_CHAR.test(text.charAt(end))) end += 1;
  let letters = end;
  for (let dot = end - 1; dot > from; dot -= 1) {
    const ch = text.charAt(dot);
    if (ch === ".") {
      if (letters - dot - 1 >= 2 && !wordAt(text, letters)) return letters;
      letters = dot;
    } else if (!LETTER.test(ch)) {
      letters = dot;
    }
  }
  return -1;
}

/** The engine's reading of an address it compares with an `EMAIL` line. */
function withRunBefore(text: string, index: number, matched: string): string {
  let start = index;
  while (/[\w.%+-]/.test(text.charAt(start - 1))) start -= 1;
  return text.slice(start, index) + matched;
}

/**
 * The floor values the engine reports itself in a file, as `(ssn)` or `(email)` and the value: what
 * its own floor finds and does not clear in the raw text and, for a source, in its decoded view. A
 * dashed SSN shape is cleared by an `ID` line, and an email by its `EMAILDOMAIN`, a global `EMAIL`
 * line, or one that names this file.
 */
function engineFloorValues(texts: readonly string[], path: string, allow: AllowList): Set<string> {
  const reported = new Set<string>();
  const fileEmails = allow.fileEmails.get(path);
  for (const text of texts) {
    for (const m of text.matchAll(DASHED_SSN)) {
      const value = m[0];
      if (allow.ids.has(value.toUpperCase()) || allow.ids.has(value.replace(/\D/g, ""))) continue;
      reported.add(`(ssn)\0${value}`);
    }
    for (const m of emailMatches(text)) {
      if (allow.emailDomains.has(m.domain.toLowerCase())) continue;
      const longer = withRunBefore(text, m.index, m.value).toLowerCase();
      if (allow.emails.has(longer) || fileEmails?.has(longer) === true) continue;
      reported.add(`(email)\0${m.value}`);
    }
  }
  return reported;
}

/**
 * The floor over one view. On the raw view, only what the engine's own floor clears (a dashed SSN
 * shape an `ID` line declares, an email an `EMAIL` line declares), since the engine reports the
 * rest. On the literal view, everything the raw view did not match and the engine does not report
 * itself from its decoded view of a source (`engineReports`), so no value is reported twice.
 */
function scanFloor(
  view: View,
  path: string,
  allow: AllowList,
  emit: Emit,
  rawValues: Set<string>,
  engineReports: ReadonlySet<string>,
): void {
  const text = view.text;
  for (const m of text.matchAll(DASHED_SSN)) {
    const value = m[0];
    if (view.literal) {
      const key = `(ssn)\0${value}`;
      if (!rawValues.has(key) && !engineReports.has(key)) emit("(ssn)", "ssn", m.index, value);
      continue;
    }
    rawValues.add(`(ssn)\0${value}`);
    if (allow.ids.has(value.toUpperCase()) || allow.ids.has(value.replace(/\D/g, ""))) {
      emit("(ssn)", "ssn", m.index, value);
    }
  }
  const fileEmails = allow.fileEmails.get(path);
  for (const m of emailMatches(text)) {
    if (allow.emailDomains.has(m.domain.toLowerCase())) continue;
    const value = m.value;
    if (view.literal) {
      const key = `(email)\0${value}`;
      if (!rawValues.has(key) && !engineReports.has(key)) emit("(email)", "email", m.index, value);
      continue;
    }
    rawValues.add(`(email)\0${value}`);
    const longer = withRunBefore(text, m.index, value).toLowerCase();
    if (allow.emails.has(longer) || fileEmails?.has(longer) === true) {
      emit("(email)", "email", m.index, value);
    }
  }
}

// ---------------------------------------------------------------------------
// The plug-in
// ---------------------------------------------------------------------------

/** The two engine helpers the plug-in needs to recognise the engine's own decoded view. */
export interface EngineHelpers {
  isSourceLiteralContainer: (relPath: string) => boolean;
  decodeSourceLiterals: (text: string) => string;
}

const PLACES: readonly string[] = [
  ...HL7_PLACES,
  ...CCDA_PLACES,
  ...X12_PLACES,
  ...TELECOM_PHI_FIELD_IDS,
  "(ssn)",
  "(email)",
];

/**
 * The `deid-fields` plug-in: the four field detectors and the two kept floor rules, over the raw
 * view and the literal view of each file.
 */
export function deidFieldDetector(helpers: EngineHelpers): PhiDetector {
  // The engine calls `detect` on a source's raw text and then, at once, on its own decoded view.
  let pending: { path: string; text: string } | undefined;
  return {
    name: "deid-fields",
    places: PLACES,
    detect(input: PhiDetectorInput): readonly PhiFinding[] {
      const { path, text, allow } = input;
      if (pending !== undefined && pending.path === path && pending.text === text) {
        pending = undefined;
        return [];
      }
      pending = undefined;
      const engineTexts = [text];
      if (helpers.isSourceLiteralContainer(path)) {
        const decoded = helpers.decodeSourceLiterals(text);
        if (decoded !== text) {
          pending = { path, text: decoded };
          engineTexts.push(decoded);
        }
      }

      const lineOf = lineIndex(text);
      const allowed = syntheticTokens(allow);
      const out: PhiFinding[] = [];
      const rawFound = new Set<string>();
      const floorValues = new Set<string>();

      const raw: View = { text, at: (o) => o, literal: false };
      const views: View[] = [raw];
      const literals = literalView(text, decodeWireEscapes);
      if (literals !== undefined) views.push(literals);
      // The same literals with every escape read as JavaScript reads it (`\u{7c}`, `\-`), added
      // when it differs. It reports only a value, and a line, the views before it did not.
      const decodedLiterals = literalView(text, decodeJavaScriptEscapes);
      const extra =
        decodedLiterals !== undefined && decodedLiterals.text !== literals?.text
          ? decodedLiterals
          : undefined;
      if (extra !== undefined) views.push(extra);
      // Read only when a literal view exists: the raw view never consults it.
      const engineReports =
        views.length === 1 ? new Set<string>() : engineFloorValues(engineTexts, path, allow);
      const reportedLines = new Set<string>();

      for (const view of views) {
        const emit: Emit = (place, rule, offset, value) => {
          const key = `${place}\0${rule}\0${value}`;
          if (view.literal) {
            if (rawFound.has(key)) return;
          }
          const line = lineOf(view.at(offset));
          const at = `${place}\0${rule}\0${String(line)}`;
          if (view === extra && reportedLines.has(at)) return;
          rawFound.add(key);
          reportedLines.add(at);
          out.push({ place, rule, line });
        };
        scanFloor(view, path, allow, emit, floorValues, engineReports);
        scanHl7(view, allowed, emit);
        scanCcda(view, allowed, emit);
        scanX12(view, allowed, emit);
        scanTelecom(view, allowed, emit);
      }
      return out;
    },
  };
}

// ---------------------------------------------------------------------------
// The scan
// ---------------------------------------------------------------------------

/**
 * Whether this script is the command, rather than a module that a test or another script imports.
 * The answer is no only when `process.argv[1]` is a file other than this one, as it is in a test
 * runner's worker. A start that names no file, such as standard input or `node --import`, runs it:
 * a scan nobody asked for is seen, and one that did not run would exit 0, which reads as clean.
 */
function invokedAsCommand(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return true;
  try {
    if (!statSync(entry).isFile()) return true;
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return true;
  }
}

// Exit 1 is reserved for hits, so nothing may reach node's default handler. The engine is loaded
// here rather than by a static import, so a missing engine refuses at 2 instead of taking node's 1.
function refuseOnFailure(err: unknown): number {
  process.stderr.write(
    `[phi-scan] the scan failed and did not complete: ${
      err instanceof Error ? err.message : String(err)
    }\n`,
  );
  return 2;
}

if (invokedAsCommand()) {
  void import("@cosyte/script-utils/phi-scan")
    .then((engine) =>
      engine.runPhiScan({
        exitCodes: { clean: 0, hits: 1, refuse: 2 },
        scanRoots: SCAN_ROOTS,
        isWalkReadable,
        isStagedReadable,
        detectors: [deidFieldDetector(engine)],
      }),
    )
    .catch(refuseOnFailure)
    .then((exitCode) => {
      process.exitCode = exitCode;
    });
}
