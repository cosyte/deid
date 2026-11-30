/**
 * **The engine's rule for display text beside a code**: a locus marked `displayText` is removed and
 * recorded `DEID_DISPLAY_TEXT_REMOVED`, whatever its kind or category says, unless the caller set
 * `keepDisplayText`: then it is kept and recorded `DEID_DISPLAY_TEXT_RETAINED`. A policy named
 * `safe-harbor` refuses the option. No row carries the value.
 *
 * Every value is synthetic.
 */

import { describe, expect, it } from "vitest";

import {
  DeidError,
  DEID_DISPOSITION_CODES,
  defineDeidPolicy,
  deidentify,
  FATAL_CODES,
  SAFE_HARBOR_CATEGORIES,
  type GenericLocus,
} from "../src/index.js";

const TEXT = "ZZENGINEDISPLAY Zzenginename";
const RESEARCH = defineDeidPolicy({ name: "synthetic-engine-display-research" });

const LOCI: readonly GenericLocus[] = [
  { path: "X-1.2", kind: "unknown", displayText: true, value: TEXT },
  // A kind or category that would otherwise route it elsewhere does not.
  { path: "X-2.2", kind: "clinical", displayText: true, value: TEXT },
  { path: "X-3.2", kind: "freetext", displayText: true, value: TEXT },
  {
    path: "X-4.2",
    kind: "identifier",
    category: SAFE_HARBOR_CATEGORIES.MRN,
    displayText: true,
    value: TEXT,
  },
];

describe("a displayText locus", () => {
  it("is removed by default, one row per locus, with no value", () => {
    const redactor = (): { text: string } => ({ text: TEXT });
    const { document, manifest } = deidentify({ loci: LOCI }, { redactor });
    expect(document.loci.map((l) => [l.value, l.disposition])).toEqual(
      LOCI.map(() => [null, "removed"]),
    );
    expect(manifest.map((m) => [m.locus, m.code, m.transform, m.category])).toEqual(
      LOCI.map((l) => [
        l.path,
        DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_REMOVED,
        "redact",
        SAFE_HARBOR_CATEGORIES.OTHER_UNIQUE_ID,
      ]),
    );
    expect(JSON.stringify(manifest)).not.toContain("ZZENGINEDISPLAY");
  });

  it("is kept and recorded on the caller's opt-in, under a policy not named safe-harbor", () => {
    const { document, manifest } = deidentify(
      { loci: LOCI },
      { policy: RESEARCH, keepDisplayText: true },
    );
    expect(document.loci.every((l) => l.value === TEXT && l.disposition === "retained")).toBe(true);
    expect(manifest.map((m) => [m.code, m.transform, m.disposition])).toEqual(
      LOCI.map(() => [DEID_DISPOSITION_CODES.DEID_DISPLAY_TEXT_RETAINED, "retain", "retained"]),
    );
    expect(JSON.stringify(manifest)).not.toContain("ZZENGINEDISPLAY");
  });

  it("refuses keepDisplayText under a policy named safe-harbor, naming no value", () => {
    for (const policy of [undefined, "safe-harbor" as const]) {
      let thrown: unknown;
      try {
        deidentify({ loci: LOCI }, { keepDisplayText: true, ...(policy ? { policy } : {}) });
      } catch (err) {
        thrown = err;
      }
      expect(thrown).toBeInstanceOf(DeidError);
      expect((thrown as DeidError).code).toBe(FATAL_CODES.DEID_POLICY_INVALID);
      expect((thrown as DeidError).message).toContain("keepDisplayText");
      expect((thrown as DeidError).message).not.toContain("ZZENGINEDISPLAY");
    }
  });

  it("leaves every unmarked locus as it was", () => {
    const { manifest } = deidentify(
      { loci: [{ path: "X-5", kind: "freetext", value: TEXT }] },
      { policy: RESEARCH, keepDisplayText: true },
    );
    expect(manifest[0]?.code).toBe(DEID_DISPOSITION_CODES.DEID_FREETEXT_BLOCKED);
  });
});

describe("the refusal's message", () => {
  it("names the option and the label, and says what to do", () => {
    let thrown: unknown;
    try {
      deidentify({ loci: LOCI }, { keepDisplayText: true });
    } catch (err) {
      thrown = err;
    }
    expect((thrown as DeidError).message).toBe(
      'a policy carrying the reserved "safe-harbor" label must not keep display text: ' +
        '"keepDisplayText" keeps free text beside a code that Safe Harbor removes. Name the policy ' +
        "distinctly.",
    );
  });
});
